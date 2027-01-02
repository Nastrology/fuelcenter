
/* ================== STATE & HELPERS ================== */
var S = { token:null, user:null, data:null, page:'dash', master:null, dirty:0, saved:{} };
var nf = new Intl.NumberFormat('id-ID');
/* Elemen bisa sudah hilang saat draw async selesai (pindah halaman/modal ditutup):
   kembalikan elemen lepas kosong agar .innerHTML/.value/.classList tidak crash. */
var $ = function(s,el){ var e=(el||document).querySelector(s); if(e) return e;
  e=document.createElement('div'); e.value=''; e.checked=false; e.src=''; e.files=[];
  try{ Object.defineProperty(e,'outerHTML',{get:function(){return '';}}); }catch(x){}
  return e; };
function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function n0(v){return nf.format(Math.round(v||0));}
function dev(v){ v=Math.round(v||0); return v===0?'<span class="num">-</span>':'<span class="num '+(v<0?'neg':'pos')+'">'+nf.format(v)+'</span>'; }
function pct(a,b){ return b? (a/b*100).toFixed(2).replace('.',',')+'%' : '-'; }
function chip(t,cls){return '<span class="chip '+cls+'">'+esc(t)+'</span>';}
function fotoRowHtml(id,label){
  return '<label class="foto-row"><img class="foto-th hidden" id="'+id+'Th" alt="">'+
    '<span class="foto-ic">▦</span><span class="foto-lb"><b>'+label+'</b><small id="'+id+'Nm">Belum ada foto</small></span>'+
    '<span class="btn ghost sm">Pilih foto</span><input type="file" id="'+id+'" accept="image/*" class="hidden"></label>';
}
function bindFotoRow(id){
  var inp=document.getElementById(id); if(!inp||inp.dataset.bound) return; inp.dataset.bound='1';
  inp.addEventListener('change',function(){
    var f=inp.files[0], th=document.getElementById(id+'Th'), nm=document.getElementById(id+'Nm');
    if(!f) return;
    if(nm) nm.textContent=f.name;
    if(th){ th.src=URL.createObjectURL(f); th.classList.remove('hidden');
      var ic=th.parentNode.querySelector('.foto-ic'); if(ic) ic.classList.add('hidden'); }
  });
}
function bindFotoRows(){ ['pFotoFlow','pFotoSample','pFotoBa','feFlow','feSample','feBa'].forEach(bindFotoRow); }
function stChip(s,a){ if(!s&&!a) return chip('-','mute'); return Math.round(s-a)===0?chip('PRESISI','ok'):chip('TIDAK PRESISI','bad'); }
function store(k,v){try{ if(v==null) sessionStorage.removeItem(k); else sessionStorage.setItem(k,v);}catch(e){}}
function recall(k){try{return sessionStorage.getItem(k);}catch(e){return null;}}
function toast(msg,ms){var t=$('#toast');t.textContent=msg;t.classList.remove('hidden');clearTimeout(toast._t);toast._t=setTimeout(function(){t.classList.add('hidden');},ms||3200);}
function loading(on,txt){$('#loading').classList.toggle('hidden',!on); if(txt) $('#loadingTxt').textContent=txt;}
function monthName(m){ if(!m) return '-'; var b=['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember']; return b[Number(m.slice(5,7))-1]+' '+m.slice(0,4); }
function dayKey(d){return S.data.month+'-'+String(d).padStart(2,'0');}
function dayLabel(d){var dt=new Date(S.data.month+'-'+String(d).padStart(2,'0')+'T00:00:00');return dt.toLocaleDateString('id-ID',{weekday:'short',day:'2-digit',month:'short'});}

/* cache baca di browser: buka ulang halaman langsung tampil; dikosongkan tiap ada simpan/hapus/upload */
var RC={}, RC_WRITE=/^api(TrfUbahDari|FuelSave|FuelDelete|UnitSave|Upload|SaveUnit|Rebuild|SetPeriode|FuelRefresh|BaUnitsSave|BaDocSave|DashCfgSave|Setting(Jalur|Tandon|App)Save|User(Reset|Unlock|Active)|SetFt|ChangePassword)/;
function rcClear(){ RC={}; }
function runC(fn){ var a=[].slice.call(arguments), k=JSON.stringify([fn].concat(a.slice(1))), e=RC[k];
  if(!e||Date.now()-e.t>120000){ var p=run.apply(null,a); e=RC[k]={t:Date.now(),p:p}; p.catch(function(){ if(RC[k]&&RC[k].p===p) delete RC[k]; }); }
  return e.p.then(function(r){ return r==null?r:JSON.parse(JSON.stringify(r)); }); }
/* live report: Dashboard + Stock Tangki auto-refresh 15 detik (web umum), plus
   Dashboard penerima lapangan agar Monitoring Intank sensor live ikut segar.
   Berhenti saat tab sembunyi, modal terbuka, atau user sedang isi/pilih filter. */
var LIVE_MS=15000, liveBusy=false;
function liveOk(){
  if(!S.token||S.tv||document.hidden) return false;
  if(S.page==='fu-tangki') {
    if(S.mode&&S.mode!=='GENERAL'&&!tgFieldReceiver()) return false;
  } else {
    if(S.mode&&S.mode!=='GENERAL') return false;
    if(S.page!=='dash'&&S.page!=='fu-stock') return false;
  }
  if(document.querySelector('#modalRoot .modal')) return false;
  var a=document.activeElement;
  if(a&&/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) return false;
  return true;
}
function liveStamp(id){
  var e=document.getElementById(id); if(!e) return;
  var d=new Date();
  e.textContent='Live · '+p2(d.getHours())+':'+p2(d.getMinutes())+':'+p2(d.getSeconds());
}
function liveTick(){
  if(liveBusy||!liveOk()) return;
  liveBusy=true; rcClear();
  var done=function(){ liveBusy=false; };
  if(S.page==='dash'){
    var rg=F.dsRng; if(!rg){ done(); return; }
    run('apiDashboard',S.token,rg[0],rg[1]).then(function(R){
      if(S.page==='dash'&&!S.tv){ F.dsR=R; dashHead(R); dashBody(R); dashDisc(rg,true); liveStamp('dsLive'); }
    }).catch(function(){}).then(done,done);
  }else if(S.page==='fu-tangki'){
    var y2=window.scrollY;
    tgLoad(true,true).then(function(){ if(S.page==='fu-tangki') window.scrollTo(0,y2); }).then(done,done);
  }else{
    var y=window.scrollY, oldB=$('#stBody')?$('#stBody').innerHTML:''; pgFStock();
    if(oldB&&$('#stBody')) $('#stBody').innerHTML=oldB;   // data lama tetap tampil sampai data baru datang
    window.scrollTo(0,y);
    setTimeout(function(){ if(S.page==='fu-stock'){ window.scrollTo(0,y); liveStamp('stLive'); } done(); },600);
  }
}
setInterval(liveTick,LIVE_MS);
function run(fn){ return FCRPC.call.apply(null,arguments); }
function run_apps_script_unused(fn){
  var args=[].slice.call(arguments,1);
  return new Promise(function(res,rej){
    google.script.run.withSuccessHandler(res).withFailureHandler(function(e){
      var m=(e&&e.message)||String(e);
      if(m.indexOf('SESSION_EXPIRED')>=0){ logout(true); rej(new Error('Sesi habis, silakan login lagi.')); return; }
      rej(new Error(m));
    }).withSuccessHandler(function(r){ if(RC_WRITE.test(fn)) rcClear(); res(r); })[fn].apply(null,args);
  });
}
function fail(e){loading(false);toast('⚠ '+(e.message||e),5000);}

/* ================== LOGIN ================== */
var BRAND = { forgotText: 'Lupa password? Login pakai NRP dan password Fuel SS6. Admin tanpa SS6: minta reset ke admin SCM-FAW.' };
(function initLogin(){
  $('#lgYear').textContent=new Date().getFullYear();
  try{ var u=localStorage.getItem('fc_user'); if(u){ $('#lu').value=u; $('#lRem').checked=true; } }catch(e){}
  $('#lpEye').onclick=function(){var p=$('#lp'),show=p.type==='password'; p.type=show?'text':'password'; $('#lpSlash').style.display=show?'none':''; this.setAttribute('aria-label',show?'Sembunyikan password':'Tampilkan password');};
  var md=null; try{ md=localStorage.getItem('fc_mode'); }catch(e){}
  var setMode=function(v){ document.querySelectorAll('#lgMode button').forEach(function(b){b.classList.toggle('on',b.dataset.v===v);}); };
  if(md) setMode(md);
  $('#lgMode').onclick=function(e){var b=e.target.closest('button'); if(b) setMode(b.dataset.v);}; FCterimaLogin();
  $('#lForgot').onclick=function(){ $('#lerr').style.color='#1D5BD8'; $('#lerr').textContent=BRAND.forgotText; };
})();
$('#loginForm').addEventListener('submit',function(ev){
  ev.preventDefault(); $('#lerr').textContent=''; $('#lerr').style.color=''; $('#lbtn').disabled=true;
  try{ if($('#lRem').checked) localStorage.setItem('fc_user',$('#lu').value.trim()); else localStorage.removeItem('fc_user'); }catch(e){}
  var mode='AUTO';
  run('apiLogin',$('#lu').value.trim(),$('#lp').value.trim(),mode).then(function(r){
    S.token=r.token; S.user=r; store('tok',r.token); $('#lp').value=''; FCterimaDeny(r)||FCRPC.gate(r,enterApp);
  }).catch(function(e){$('#lerr').textContent=e.message;}).finally(function(){$('#lbtn').disabled=false;});
});
function logout(silent){
  if(S.token && !silent) run('apiLogout',S.token).catch(function(){});
  S.token=null; store('tok',null); fcResetSession(); $('#app').classList.add('hidden'); $('#loginWrap').classList.remove('hidden');
}
function fcResetSession(){   // forget everything of the previous login: read cache, blocking overlays, modal, pending photos, page state
  try{ rcClear(); }catch(e){} try{ if(window.FCRPC&&FCRPC.closeOverlays) FCRPC.closeOverlays(); }catch(e){} try{ closeModal(); }catch(e){}
  try{ if(typeof FTPH!=='undefined') FTPH={}; }catch(e){}
  try{ fcNotifStop(); }catch(e){} try{ fcRefreshStop(); }catch(e){} F={init:null}; S.data=null; S.master=null; S.saved={}; S.dirty=0; S.page='dash'; var pg=$('#page'); if(pg) pg.innerHTML='';
}
$('#logoutBtn').onclick=function(){logout(false);};
(function boot(){
  var t=recall('tok'); if(!t) return;
  S.token=t;
  run('apiCheck',t).then(function(u){S.user=u;FCterimaDeny(u)||FCRPC.gate(u,enterApp);}).catch(function(){S.token=null;store('tok',null);});
})();

function enterApp(){
  fcResetSession(); $('#loginWrap').classList.add('hidden'); $('#app').classList.remove('hidden');
  $('#userInfo').innerHTML='<b>'+esc(S.user.name)+'</b><small>'+esc(S.user.jabatan||'')+(S.user.jabatan?' · ':'')+esc(S.user.role)+' · '+esc(S.user.mode||'GENERAL')+'</small>';
  $('#userInfo').style.cursor='pointer'; $('#userInfo').title='Klik untuk mode gelap/terang'; $('#userInfo').onclick=function(){ if(window.FCtheme) FCtheme.set(FCtheme.get()==='dark'?'light':'dark'); };
  $('#userAv').textContent=String(S.user.name||'?').trim().split(/\s+/).map(function(w){return w[0];}).slice(0,2).join('').toUpperCase();
  var lg=$('#lgLogo'); if(lg&&lg.src) $('#sbLogo').src=lg.src;
  roleHide();
  document.body.classList.toggle('ro-nodel',S.user.role!=='ADMIN'); document.body.classList.toggle('ro-viewer',S.user.role==='VIEWER');
  applyMode(); FCftHeader(); fcNotifStart(); fcRefreshStart();
  if(String(S.user.role||'').toUpperCase()==='OPERATOR'){ goPage('fu-kelengkapan'); return; }   // operator langsung form Kelengkapan FT
  if(FCrecvEnter()) return;
  if(S.mode==='TRANSFER'){ goPage('fu-trf'); return; }
  if(S.mode==='RECEIVING'){ goPage('fu-tangki'); return; }   // bukan penerima lapangan: halaman tangki menampilkan pemberitahuan, tanpa memanggil endpoint
  goPage('dash');
  setTimeout(function(){ fuInit().then(function(){ return S.mode==='GENERAL'?runC('apiUnitList',S.token):null; }).catch(function(){}); },400);   // siapkan data di belakang
  loadMonth('').then(function(){ if(S.page.indexOf('fu-')!==0) render(); });
}

/* ---- mode login: GENERAL (semua), TRANSFER (HP, transfer saja), RECEIVING (semua menu penerima) ---- */
var MODE_PG={TRANSFER:['fu-trf','fu-ft'],RECEIVING:['fu-tangki','fu-recv','fu-flow','fu-rcv-snd']};
var RCV_ONLY=['fu-rcv-sum','fu-rcv-snd'];   // menu khusus Mode Receiving: tidak dibuka di mode lain
/* Mode RECEIVING khusus penerima lapangan: Tangki, Input Penerimaan, Ringkasan, Sounding.
   Menu lain (Dashboard, Unit Transportir) tidak ditampilkan. Pintu lama /terima (?terima=1)
   tetap mendarat di halaman Penerimaan untuk kompatibilitas, tetapi penerima lapangan
   tetap boleh klik tab DASHBOARD/NON-PO dari sana (29 Des 2026: tab tampil di halaman
   ringkas ?terima=1, kliknya dulu ditolak diam-diam karena daftar halamannya fu-recv saja). Data tangki sendiri hanya
   untuk fieldReceiver (FUELMAN+RECEIVING+boleh_terima) atau mode GENERAL (ADMIN/SCM/GL/
   VIEWER), sama persis guard backend; STAFF/VIEWER mode RECEIVING melihat menu yang sama
   tetapi halaman menampilkan pemberitahuan login Mode General, tanpa memanggil endpoint. */
function tgFieldReceiver(){
  var u=S.user, mode=S.mode||(u&&u.mode);
  if(!u||u.role!=='FUELMAN'||mode!=='RECEIVING') return false;
  if(u.boleh_terima!=null) return u.boleh_terima===true;
  return u.terima===true;
}
function tgModePages(){
  if(S.mode==='RECEIVING'&&FCterimaUrl()&&!tgFieldReceiver()) return ['fu-recv'];   // pintu /terima: bukan penerima lapangan input saja; penerima lapangan tetap menu penerima penuh
  var L=FCmodePages(MODE_PG[S.mode]);
  if(!L) return null;   // GENERAL: semua menu, termasuk fu-tangki
  return L.slice();
}
function modeOk(p){ if(S.user&&String(S.user.role||'').toUpperCase()==='OPERATOR') return p==='fu-kelengkapan'; var L=tgModePages(); return L?L.indexOf(p)>=0:RCV_ONLY.indexOf(p)<0; }
/* role: .adm buttons are ADMIN only, .admU (UPLOAD DATA BASE) ADMIN/SCM/GL (kartu MASTER UNIT ikut endpoint POST /unit) */
function roleAsli(){ return (S.user&&S.user.roleAsli)||(typeof F!=='undefined'&&F&&F.init&&F.init.user&&F.init.user.roleAsli)||(typeof F!=='undefined'&&F&&F.init&&F.init.roleAsli)||(S.user&&S.user.role)||''; }   // role asli: login/apiCheck di S.user.roleAsli, apiFuelInit di F.init.user.roleAsli (bukan F.init.roleAsli)
function isGlUser(){ if(String(roleAsli()||'').trim().toUpperCase()==='GL') return true; var j=String((S.user&&S.user.jabatan)||(typeof F!=='undefined'&&F&&F.init&&F.init.user&&F.init.user.jabatan)||(typeof F!=='undefined'&&F&&F.init&&F.init.jabatan)||''); return /(^|[^A-Z])GL([^A-Z]|$)|GL\s*FUEL|FUEL\s*GL|GROUP\s*LEADER|LEADER\s*GROUP/i.test(j); }   // GL bisa role ADMIN dengan jabatan GL FUEL (akun Toha): menu Approval Dokumen tetap muncul
function namaNorm(v){ return String(v||'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim(); }
function isApprovalUser(){ return isGlUser()||['ADMIN','SCM'].indexOf(String(roleAsli()||'').trim().toUpperCase())>=0; }   // Approval Dokumen di bawah RKB: admin sama seperti GL
function isApprovalAdmin(){ return !isGlUser()&&['ADMIN','SCM'].indexOf(String(roleAsli()||'').trim().toUpperCase())>=0; }   // admin report + boleh approve/tolak deviasi penerimaan; dokumen GL lain tetap GL terpilih
function rkbMine(x){ var me=namaNorm(S.user&&S.user.name); return !!me&&namaNorm(x&&x.gl)===me; }
function roleHide(){
  document.querySelectorAll('.adm').forEach(function(b){b.classList.toggle('hidden',!S.user||S.user.role!=='ADMIN');});
  document.querySelectorAll('.admU').forEach(function(b){b.classList.toggle('hidden',!S.user||['ADMIN','SCM','GL'].indexOf(S.user.role)<0);});
  document.querySelectorAll('.glOnly').forEach(function(b){b.classList.toggle('hidden',!S.user||!isGlUser()||b.classList.contains('md-off'));});
  document.querySelectorAll('.apDokOnly').forEach(function(b){b.classList.toggle('hidden',!S.user||!isApprovalUser()||b.classList.contains('md-off'));});
  document.querySelectorAll('.rekApOnly').forEach(function(b){b.classList.toggle('hidden',!S.user||['ADMIN','SCM','GL'].indexOf(S.user.role)<0);});
  document.querySelectorAll('.rdOnly').forEach(function(b){b.classList.toggle('hidden',!S.user||!isApprovalUser()||b.classList.contains('md-off'));});
  document.querySelectorAll('.stockBibOnly').forEach(function(b){b.classList.toggle('hidden',!S.user||!(isApprovalUser()||['ADMIN','SCM','GL'].indexOf(String(S.user.role||'').toUpperCase())>=0)||b.classList.contains('md-off'));});
}
/* Tab lama tidak memuat JS baru sesudah deploy (kasus Approve Semua tidak muncul
   di akun Ocep): cek berkala versi main.js di index, tampilkan banner muat ulang
   bila berubah. Tidak auto-reload supaya input yang belum tersimpan tidak hilang. */
var FC_VER_CEK=null;
function fcVersiSekarang(){ var sc=document.querySelector('script[src*="/js/main.js?v="]'); var m=sc&&String(sc.getAttribute('src')).match(/[?&]v=([^&]+)/); return m?m[1]:''; }
function fcCekVersiBaru(){
  if(document.hidden||!window.fetch) return;
  fetch('/?fcver='+Date.now(),{cache:'no-store',credentials:'same-origin'}).then(function(r){ return r.ok?r.text():''; }).then(function(t){
    var m=t.match(/\/js\/main\.js\?v=([^"&< ]+)/); if(!m) return;
    var kini=fcVersiSekarang(); if(!kini||m[1]===kini||document.querySelector('#fcVerBaru')) return;
    var d=document.createElement('div'); d.id='fcVerBaru';
    d.style.cssText='position:fixed;left:50%;transform:translateX(-50%);bottom:18px;z-index:9999;background:#1e40af;color:#fff;padding:10px 14px;border-radius:999px;box-shadow:0 8px 24px rgba(0,0,0,.25);display:flex;gap:10px;align-items:center;font-size:13px;max-width:92vw';
    d.innerHTML='<span>Versi baru FuelCenter tersedia.</span><button type="button" style="background:#fff;color:#1e40af;border:0;border-radius:999px;padding:6px 12px;font-weight:700;cursor:pointer">Muat ulang</button>';
    d.querySelector('button').onclick=function(){ location.reload(); };
    document.body.appendChild(d);
  }).catch(function(){});
}
if(!FC_VER_CEK){ FC_VER_CEK=setInterval(fcCekVersiBaru,5*60*1000); document.addEventListener('visibilitychange',function(){ if(!document.hidden) fcCekVersiBaru(); }); }
var NAV_GENERAL=[
  ['Dashboard',['dash','fu-dash-simulasi','fu-recv-dash']],
  ['Penerimaan',['fu-recv','fu-nonpo','fu-monpo']],
  ['Transfer & Stok',['fu-trf','fu-stock','fu-jalur','fu-simulasi']],
  ['Pengeluaran',['fu-rekap-daily','fu-sarana','fu-belum-terkirim','tg:Laporan Fuel','fu-refuel-report','fu-ft','fu-cleanliness','fu-discrepancy','fu-stock-bib','fu-flowmeter-ft']],
  ['Presisi',['tg:Presisi Laporan vs SAP']],
  ['Unit & Manpower',['fu-peta-hd','fu-manpower','fu-kelengkapan']],
  ['Monitoring SLA All',['fu-sla','fu-sla-hd','fu-sla-a2b-track','fu-sla-a2b-wheel','fu-sla-a2s','fu-sla-non-a2b','fu-sla-sarana']],
  ['Perencanaan & Dokumen',['fu-rkb','tg:Berita Acara','fu-rkb-approval','fu-arsip-ba']]
];
/* nama pendek di sidebar General saja; judul halaman, data-l, dan sidebar Receiving/Transfer/Operator tetap */
var NAV_NAMA={'dash':'General','fu-dash-simulasi':'Simulasi Maintank','fu-recv-dash':'Penerimaan','fu-jalur':'Monitoring Jalur','fu-cleanliness':'Cleanliness Filter'};
/* ikon sidebar General: satu menu satu ikon, tidak ada yang kembar (kunci = data-p atau tg:<grup>) */
var NAV_IKON={
  'fu-recv-dash':'<path d="M3 18a9 9 0 1 1 18 0M12 18l4-6M3 18h18"/>',
  'fu-nonpo':'<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9"/>',
  'fu-monpo':'<circle cx="11" cy="11" r="7"/><path d="M16 16l5 5M8 11h6"/>',
  'fu-simulasi':'<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  'fu-sarana':'<path d="M3 16V7a2 2 0 0 1 2-2h13a3 3 0 0 1 3 3v8M3 16h18M3 11h18M9 5v6M15 5v6"/><circle cx="7.5" cy="17.5" r="2"/><circle cx="16.5" cy="17.5" r="2"/>',
  'fu-belum-terkirim':'<path d="M21 3L10 14M21 3l-7 18-4-7-7-4z"/>',
  'fu-discrepancy':'<path d="M12 4l9 16H3zM12 10v4M12 17v.5"/>',
  'fu-sla-a2b-track':'<rect x="2" y="14" width="20" height="7" rx="3.5"/><path d="M6 14V7h7l3 7M7 17.5h.01M12 17.5h.01M17 17.5h.01"/>',
  'fu-sla-a2b-wheel':'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/><path d="M12 3v6M12 15v6M3 12h6M15 12h6"/>',
  'fu-sla-a2s':'<path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L3 17.8V21h3.2l6.3-6.3a4 4 0 0 0 5.2-5.4l-2.6 2.6-2.6-.7-.7-2.6z"/>',
  'fu-sla-non-a2b':'<path d="M13 2L5 14h6l-1 8 8-12h-6z"/>',
  'fu-sla-sarana':'<rect x="4" y="4" width="16" height="13" rx="2"/><path d="M4 11h16M12 4v7M8 17v3M16 17v3"/>',
  'fu-unit':'<circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h7a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h7"/>',
  'tg:Berita Acara':'<path d="M4 21h16M14 4l4 4-9 9H5v-4z"/>',
  'fu-rkb-approval':'<path d="M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6zM9 12l2 2 4-4"/>',
  'fu-arsip-ba':'<path d="M3 8h18v3H3zM5 11v9h14v-9M10 15h4"/>'
};
var NAV_IKON_ASAL={};
function navNama(general){
  Object.keys(NAV_NAMA).forEach(function(k){
    document.querySelectorAll('#tabs button[data-p="'+k+'"]:not(.rcv-only)').forEach(function(b){
      var t=b.querySelector('span'); if(t){ t.textContent=general?NAV_NAMA[k]:b.dataset.l; t.style.textTransform=general?'none':''; }
    });
  });
  Object.keys(NAV_IKON).forEach(function(k){
    var g=document.querySelector(k.indexOf('tg:')===0?'#tabs .tg[data-l="'+k.slice(3)+'"] .tg-h svg':'#tabs button[data-p="'+k+'"]:not(.rcv-only) svg');
    if(!g) return;
    if(!(k in NAV_IKON_ASAL)) NAV_IKON_ASAL[k]=g.innerHTML;
    g.innerHTML=general?NAV_IKON[k]:NAV_IKON_ASAL[k];
  });
}
var NAV_ASAL=null;   // susunan asli: [[grup,[isi…]]…]
function navSusun(general){
  var nav=$('#tabs'); if(!nav) return;
  navNama(general);
  if(!NAV_ASAL) NAV_ASAL=[].slice.call(nav.children).map(function(g){ return [g,[].slice.call(g.children)]; });
  [].slice.call(nav.children).forEach(function(g){ if(!NAV_ASAL.some(function(x){return x[0]===g;})) nav.removeChild(g); });
  NAV_ASAL.forEach(function(x){ nav.appendChild(x[0]); x[1].forEach(function(c){ x[0].appendChild(c); }); });
  if(!general) return;
  var isi=[]; NAV_ASAL.forEach(function(x){ isi=isi.concat(x[1]); });
  var sebelum=nav.firstChild;
  NAV_GENERAL.forEach(function(d){
    var asal=NAV_ASAL.filter(function(x){return x[0].dataset.l===d[0];})[0], g=asal&&asal[0];
    if(!g){ g=document.createElement('div'); g.className='ng'; g.dataset.l=d[0];
      g.innerHTML='<button type="button" class="lb ng-h" aria-expanded="true">'+esc(d[0])+'</button>'; }
    nav.insertBefore(g,sebelum===g?g.nextSibling:sebelum); if(sebelum===g) sebelum=g.nextSibling;
    d[1].forEach(function(k){
      var el=isi.filter(function(c){ return k.indexOf('tg:')===0?(c.classList.contains('tg')&&c.dataset.l===k.slice(3)):(c.dataset.p===k&&!c.classList.contains('rcv-only')); })[0];
      if(el) g.appendChild(el);
    });
  });
}
function applyMode(){
  S.mode=(S.user&&S.user.mode)||'GENERAL';
  document.body.classList.toggle('md-trf',S.mode==='TRANSFER'); document.body.classList.toggle('md-rcv',S.mode==='RECEIVING'); FCbodyClasses();
  var nav=$('#tabs'), L=tgModePages();
  navSusun(S.mode==='GENERAL'&&String((S.user&&S.user.role)||'').toUpperCase()!=='OPERATOR');
  if(S.user&&String(S.user.role||'').toUpperCase()==='OPERATOR'){
    nav.querySelectorAll('button[data-p]').forEach(function(b){ b.classList.toggle('hidden',b.dataset.p!=='fu-kelengkapan'); });
    nav.querySelectorAll('.lb').forEach(function(x){x.classList.add('hidden');});
    navSync(); return;
  }
  nav.querySelectorAll('.md-off').forEach(function(x){x.classList.remove('md-off','hidden');});
  roleHide();   // the reset above also un-hides role buttons a previous session's mode had hidden
  if(S.mode!=='RECEIVING') nav.querySelectorAll('.rcv-only').forEach(function(b){ b.classList.add('md-off','hidden'); });
  if(S.mode==='RECEIVING') nav.querySelectorAll('.gen-only').forEach(function(b){ b.classList.add('md-off','hidden'); });   // label web baru; penerima tetap label lama
  if(L) nav.querySelectorAll('.ng.closed').forEach(function(g){ g.classList.remove('closed'); });   // penerima/transfer: kelompok tidak ditutup
  if(!L){ navSync(); return; }
  nav.querySelectorAll('button[data-p]').forEach(function(b){ if(L.indexOf(b.dataset.p)<0&&!b.classList.contains('hidden')) b.classList.add('md-off','hidden'); });
  nav.querySelectorAll('.lb').forEach(function(x){x.classList.add('md-off','hidden');});
  nav.querySelectorAll('.ng2,.ng').forEach(function(g){ if(!g.querySelector('button[data-p]:not(.hidden)')) g.classList.add('md-off','hidden'); });
  navSync();
}
/* menu: a tab group (.tg) or section (.ng) with no page this user/mode may open is hidden (roles hide buttons with .adm/.admU, modes with .md-off) */
function navSync(){
  document.querySelectorAll('#tabs .tg,#tabs .ng').forEach(function(g){ g.classList.toggle('nv-off',!g.querySelector('button[data-p]:not(.hidden)')); });
}
/* tabs inside a page: the pages of one menu group (.tg) show as tabs above the page */
function tabLabel(b){ if(b.dataset.t||b.dataset.l) return b.dataset.t||b.dataset.l; var t=b.childNodes[0].textContent.trim(); return t===t.toUpperCase()? t.toLowerCase().replace(/(^|[\s&])([a-z])/g,function(m,a,c){ return a+c.toUpperCase(); }) : t; }
function ptabsRender(){
  var box=$('#ptabs'); if(!box) return;
  var b=document.querySelector('#tabs button[data-p="'+S.page+'"]'), tg=b&&b.closest('.tg');
  var L=tg?[].slice.call(tg.querySelectorAll('.tg-pages button[data-p]')).filter(function(x){return !x.classList.contains('hidden');}):[];
  if(tg&&tg.dataset.l==='Berita Acara') L=[];   /* pilihan BA jadi satu filter di samping tanggal, bukan pill */
  box.classList.toggle('hidden',L.length<2);
  /* semua grup: pilihan halaman jadi satu filter dropdown, bukan pill berjajar */
  box.innerHTML=L.length<2?'':'<select id="ptSel" aria-label="Pilihan ' +esc(tg.dataset.l||'halaman')+'" title="Pilihan '+esc(tg.dataset.l||'halaman')+'">'+L.map(function(x){ var bd=x.querySelector('.badge:not(.hidden)');
    return '<option value="'+esc(x.dataset.p)+'"'+(x===b?' selected':'')+'>'+esc(tabLabel(x))+(bd?' ('+esc(bd.textContent)+')':'')+'</option>'; }).join('')+'</select>';
  var sel=$('#ptSel'); if(sel) sel.onchange=function(){ goPage(this.value); };
}
/* Berita Acara: semua pilihan jadi satu filter (select) di samping tanggal */
function baSelHtml(){
  var b=document.querySelector('#tabs button[data-p="'+S.page+'"]'), tg=b&&b.closest('.tg');
  if(!tg) return '';
  var L=[].slice.call(tg.querySelectorAll('.tg-pages button[data-p]')).filter(function(x){return !x.classList.contains('hidden');});
  return '<select id="baSel" aria-label="Pilihan Berita Acara" title="Pilihan Berita Acara">'+L.map(function(x){
    return '<option value="'+esc(x.dataset.p)+'"'+(x===b?' selected':'')+'>'+esc(tabLabel(x))+'</option>'; }).join('')+'</select>';
}
function baSelBind(){ var s=$('#baSel'); if(s) s.onchange=function(){ goPage(this.value); }; }

/* ================== FILTER TABEL SEPERTI EXCEL ===========   Tambahan saja di web GENERAL non-Operator: panah kecil di header kolom.
   Isi/kolom/baris tidak dihapus; filter hanya menyembunyikan sementara
   baris yang tidak dipilih, Hapus filter mengembalikan semuanya.
   Filter/kontrol di atas tabel tidak disentuh. Tabel form/input, print,
   kalender, layout, dan akun penerimaan/transfer/operator dilewati. */
var TFLT_STATE={}, TFLT_POP=null, TFLT_SCAN_T=null;
function tfltGeneral(){
  return !!(S.token&&S.user&&(!S.mode||S.mode==='GENERAL')&&String(S.user.role||'').toUpperCase()!=='OPERATOR'&&!S.tv);
}
function tfltText(el){
  if(!el) return '';
  var c=el.cloneNode(true);
  c.querySelectorAll('.tflt-btn,.tflt-status').forEach(function(x){x.remove();});
  return String(c.textContent||'').replace(/\s+/g,' ').trim();
}
function tfltVal(cell){
  var v=tfltText(cell);
  return v===''||v==='-'||v==='—'?'':v;
}
function tfltNum(v){
  var s=String(v==null?'':v).trim().replace(/\u2212/g,'-');
  if(!s||s==='-'||s==='—') return null;
  var neg=/^\(.*\)$/.test(s); if(neg) s=s.slice(1,-1);
  s=s.replace(/^(rp|idr)\s*/i,'').replace(/\s*(l|liter|kl|kg|%|hari|unit|trx|transaksi)$/i,'').trim();
  if(!/^[+-]?[\d.,]+$/.test(s)) return null;
  if(s.indexOf(',')>=0) s=s.replace(/\./g,'').replace(',','.');
  else if(/^[+-]?\d{1,3}(\.\d{3})+$/.test(s)) s=s.replace(/\./g,'');
  var n=Number(s);
  return isFinite(n)?(neg?-n:n):null;
}
function tfltDate(v){
  var s=String(v||'').trim(), m;
  m=s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if(m) return new Date(+m[1],+m[2]-1,+m[3],+(m[4]||0),+(m[5]||0),+(m[6]||0)).getTime();
  m=s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if(m) return new Date(+m[3],+m[2]-1,+m[1],+(m[4]||0),+(m[5]||0)).getTime();
  var mon={jan:0,feb:1,mar:2,apr:3,mei:4,may:4,jun:5,jul:6,agu:7,aug:7,sep:8,okt:9,oct:9,nov:10,des:11,dec:11};
  m=s.toLowerCase().match(/^(\d{1,2})\s+(jan|feb|mar|apr|mei|may|jun|jul|agu|aug|sep|okt|oct|nov|des|dec)[a-z]*\s+(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if(m) return new Date(+m[3],mon[m[2]],+m[1],+(m[4]||0),+(m[5]||0)).getTime();
  m=s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if(m) return (+m[1])*3600+(+m[2])*60+(+(m[3]||0));
  return null;
}
function tfltCmp(a,b){
  if(a===''&&b!=='') return 1;
  if(b===''&&a!=='') return -1;
  var na=tfltNum(a), nb=tfltNum(b);
  if(na!=null&&nb!=null) return na-nb;
  var da=tfltDate(a), db=tfltDate(b);
  if(da!=null&&db!=null) return da-db;
  return String(a).localeCompare(String(b),'id',{numeric:true,sensitivity:'base'});
}
function tfltRows(table){
  var tb=table.tBodies&&table.tBodies[0]; if(!tb) return {data:[],pinned:[],empty:[]};
  var data=[],pinned=[],empty=[];
  [].slice.call(tb.rows).forEach(function(r){
    var cells=[].slice.call(r.cells||[]);
    if(!cells.length||cells.some(function(c){return (c.colSpan||1)>1;})){ empty.push(r); return; }
    var first=tfltText(cells[0]).toUpperCase();
    if(r.classList.contains('tot')||r.classList.contains('total')||/^(TOTAL|JUMLAH|GRAND TOTAL)\b/.test(first)) pinned.push(r);
    else data.push(r);
  });
  return {data:data,pinned:pinned,empty:empty};
}
function tfltHead(table){
  if(!table.tHead||!table.tHead.rows.length) return null;
  return table.tHead.rows[0];
}
function tfltEligible(table){
  if(!tfltGeneral()||!table||table.dataset.tfltSkip!=null) return false;
  if(!table.closest('#page,#modalRoot')) return false;
  if(table.closest('.ba-doc,.print,.print-area,[data-print],.calendar,.cal,.tflt-pop')) return false;
  if(table.classList.contains('fform')||table.classList.contains('no-filter')||table.classList.contains('calendar')) return false;
  if(table.querySelector('table')) return false;
  var head=tfltHead(table); if(!head||head.cells.length<2) return false;
  if([].slice.call(head.cells).some(function(c){return (c.colSpan||1)>1||(c.rowSpan||1)>1;})) return false;
  var rows=tfltRows(table);
  if(!rows.data.length) return false;
  /* tabel form/input: ada isian di badan tabel -> jangan disentuh */
  if(rows.data.some(function(r){return r.querySelector('input,select,textarea,[contenteditable="true"]');})) return false;
  var same=rows.data.filter(function(r){return r.cells.length===head.cells.length;}).length;
  return same>=Math.ceil(rows.data.length/2);
}
function tfltTitle(table){
  var card=table.closest('.card,.modal,section,div');
  var h=card&&card.querySelector('h1,h2,h3,h4');
  return h?tfltText(h):'';
}
function tfltKey(table,occurrence){
  var head=tfltHead(table);
  var sig=[].slice.call(head.cells).map(function(c){return tfltText(c);}).join('|');
  return [S.page||'',tfltTitle(table),sig,occurrence||0].join('::');
}
function tfltState(table){
  var key=table.dataset.tfltKey;
  if(!TFLT_STATE[key]) TFLT_STATE[key]={filters:{},sort:null};
  return TFLT_STATE[key];
}
function tfltFmt(n,header){
  var dec=Math.abs(n%1)>0.000001;
  var s=new Intl.NumberFormat('id-ID',{minimumFractionDigits:dec?2:0,maximumFractionDigits:dec?2:0}).format(n);
  return /%/.test(header||'')?s+'%':s;
}
function tfltApply(table){
  if(!table||!table.isConnected) return;
  var head=tfltHead(table), st=tfltState(table), rows=tfltRows(table);
  var active=Object.keys(st.filters).filter(function(k){return st.filters[k]&&st.filters[k].length;});
  var visible=0;
  rows.data.forEach(function(r){
    var show=active.every(function(k){
      var idx=+k, cell=r.cells[idx];
      return cell&&st.filters[k].indexOf(tfltVal(cell))>=0;
    });
    r.classList.toggle('tflt-hide',!show);
    if(show) visible++;
  });
  rows.empty.forEach(function(r){ r.classList.toggle('tflt-hide',active.length>0&&visible>0); });
  if(st.sort){
    var idx=st.sort.idx, dir=st.sort.dir, tb=table.tBodies[0];
    rows.data.slice().sort(function(a,b){
      return dir*tfltCmp(tfltVal(a.cells[idx]),tfltVal(b.cells[idx]));
    }).forEach(function(r){ tb.appendChild(r); });
    rows.pinned.forEach(function(r){ tb.appendChild(r); });
    rows.empty.forEach(function(r){ tb.appendChild(r); });
  }
  [].slice.call(head.cells).forEach(function(th,i){
    var btn=th.querySelector('.tflt-btn');
    var on=!!(st.filters[i]&&st.filters[i].length)||!!(st.sort&&st.sort.idx===i);
    th.classList.toggle('tflt-active',on);
    if(btn){ btn.classList.toggle('on',on); btn.setAttribute('aria-label','Filter '+(tfltText(th)||'kolom '+(i+1))+(on?' (aktif)':'')); }
  });
  /* footer: total hasil filter hanya untuk kolom jumlah yang aman dijumlah */
  if(table.tFoot){
    [].slice.call(table.tFoot.rows).forEach(function(fr){
      [].slice.call(fr.cells).forEach(function(cell,i){
        if(cell.dataset.tfltOrig==null) cell.dataset.tfltOrig=cell.innerHTML;
        if(!active.length){ cell.innerHTML=cell.dataset.tfltOrig; return; }
        var header=tfltText(head.cells[i]||cell);
        if(i===0){ cell.innerHTML=esc(tfltText(cell).replace(/\s*\(hasil filter\)$/i,'')||'TOTAL')+' <small>(hasil filter)</small>'; return; }
        if(/%|rata|average|coverage|ketahanan|utilisasi|presisi/i.test(header)) return;
        var orig=tfltNum(tfltText(cell));
        if(orig==null) return;
        var vals=rows.data.filter(function(r){return !r.classList.contains('tflt-hide')&&r.cells[i];}).map(function(r){return tfltNum(tfltVal(r.cells[i]));});
        if(!vals.length||vals.some(function(v){return v==null;})) return;
        cell.textContent=tfltFmt(vals.reduce(function(a,b){return a+b;},0),header);
      });
    });
  }
  var status=table.parentNode&&table.parentNode.querySelector(':scope > .tflt-status[data-for="'+table.dataset.tfltId+'"]');
  if(status){
    status.classList.toggle('hidden',!active.length&&!st.sort);
    status.innerHTML=(active.length?('Filter aktif: <b>'+visible+'</b> dari <b>'+rows.data.length+'</b> baris'):'Urutan kolom aktif')+
      ' <button type="button" class="tflt-clear">Hapus filter</button>';
    var clear=status.querySelector('.tflt-clear');
    if(clear) clear.onclick=function(){ st.filters={}; st.sort=null; tfltApply(table); };
  }
}
function tfltClosePop(){
  if(TFLT_POP){ TFLT_POP.remove(); TFLT_POP=null; }
}
function tfltOpen(table,idx,btn){
  tfltClosePop();
  var head=tfltHead(table), header=tfltText(head.cells[idx])||('Kolom '+(idx+1));
  var rows=tfltRows(table).data;
  var values=[];
  rows.forEach(function(r){ var v=tfltVal(r.cells[idx]); if(values.indexOf(v)<0) values.push(v); });
  values.sort(tfltCmp);
  var st=tfltState(table);
  var selected=st.filters[idx]?st.filters[idx].slice():values.slice();
  var pop=document.createElement('div');
  pop.className='tflt-pop';
  pop.innerHTML='<div class="tflt-pop-h">'+esc(header)+'</div>'+
    '<button type="button" class="tflt-act" data-sort="1">Urutkan naik</button>'+
    '<button type="button" class="tflt-act" data-sort="-1">Urutkan turun</button>'+
    (st.filters[idx]?'<button type="button" class="tflt-act" data-clear="1">Hapus filter</button>':'')+
    '<input type="search" class="tflt-search" placeholder="Cari..." aria-label="Cari nilai '+esc(header)+'">'+
    '<label class="tflt-all"><input type="checkbox" class="tflt-allbox"> Pilih semua</label>'+
    '<div class="tflt-list"></div>'+
    '<div class="tflt-foot"><button type="button" class="btn ghost sm" data-cancel>Batal</button>'+
    '<button type="button" class="btn acc sm" data-ok>OK</button></div>';
  document.body.appendChild(pop); TFLT_POP=pop;
  var list=pop.querySelector('.tflt-list'), search=pop.querySelector('.tflt-search'), all=pop.querySelector('.tflt-allbox');
  function draw(){
    var q=search.value.trim().toLowerCase();
    var shown=values.filter(function(v){return !q||(v||'(kosong)').toLowerCase().indexOf(q)>=0;});
    list.innerHTML=shown.slice(0,300).map(function(v){
      return '<label><input type="checkbox" value="'+esc(v)+'"'+(selected.indexOf(v)>=0?' checked':'')+'> '+esc(v||'(kosong)')+'</label>';
    }).join('')+(shown.length>300?'<div class="tflt-note">Menampilkan 300 nilai pertama. Pakai Cari untuk mempersempit.</div>':'')+
      (!shown.length?'<div class="tflt-note">Tidak ada nilai cocok.</div>':'');
    all.checked=values.length>0&&values.every(function(v){return selected.indexOf(v)>=0;});
    all.indeterminate=!all.checked&&selected.length>0;
  }
  draw();
  search.oninput=draw;
  list.onchange=function(e){
    if(e.target.type!=='checkbox') return;
    var v=e.target.value;
    if(e.target.checked){ if(selected.indexOf(v)<0) selected.push(v); }
    else selected=selected.filter(function(x){return x!==v;});
    all.checked=values.every(function(x){return selected.indexOf(x)>=0;});
    all.indeterminate=!all.checked&&selected.length>0;
  };
  all.onchange=function(){ selected=all.checked?values.slice():[]; draw(); };
  pop.querySelectorAll('[data-sort]').forEach(function(b){ b.onclick=function(){
    st.sort={idx:idx,dir:+b.dataset.sort}; tfltClosePop(); tfltApply(table);
  };});
  var clr=pop.querySelector('[data-clear]');
  if(clr) clr.onclick=function(){ delete st.filters[idx]; tfltClosePop(); tfltApply(table); };
  pop.querySelector('[data-cancel]').onclick=tfltClosePop;
  pop.querySelector('[data-ok]').onclick=function(){
    if(selected.length===values.length) delete st.filters[idx];
    else st.filters[idx]=selected.slice();
    tfltClosePop(); tfltApply(table);
  };
  var r=btn.getBoundingClientRect(), pw=Math.min(280,window.innerWidth-16);
  pop.style.width=pw+'px';
  pop.style.left=Math.max(8,Math.min(r.left,window.innerWidth-pw-8))+'px';
  var ph=pop.offsetHeight;
  pop.style.top=(r.bottom+ph+8<=window.innerHeight?r.bottom+4:Math.max(8,r.top-ph-4))+'px';
  search.focus();
}
document.addEventListener('click',function(e){
  if(TFLT_POP&&!TFLT_POP.contains(e.target)&&!e.target.closest('.tflt-btn')) tfltClosePop();
});
document.addEventListener('keydown',function(e){ if(e.key==='Escape') tfltClosePop(); });
window.addEventListener('resize',tfltClosePop);
var TFLT_ID=0;
function tfltEnhance(table,occurrence){
  if(!tfltEligible(table)) return false;
  if(!table.dataset.tfltKey) table.dataset.tfltKey=tfltKey(table,occurrence);
  if(!table.dataset.tfltId) table.dataset.tfltId='t'+(++TFLT_ID);
  var head=tfltHead(table);
  [].slice.call(head.cells).forEach(function(th,i){
    if(th.querySelector('.tflt-btn')) return;
    var label=tfltText(th);
    if(!label||/^(aksi|action|edit|hapus|foto|bukti|#|no\.?)$/i.test(label)) return;
    if(th.querySelector('input,select,textarea,button,a')) return;
    var btn=document.createElement('button');
    btn.type='button'; btn.className='tflt-btn'; btn.title='Filter '+label;
    btn.setAttribute('aria-label','Filter '+label);
    btn.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16l-6.2 7.2V19l-3.6 2v-8.8L4 5z"/></svg>';
    btn.onclick=function(ev){ ev.preventDefault(); ev.stopPropagation(); tfltOpen(table,i,btn); };
    th.appendChild(btn);
  });
  if(table.parentNode&&!table.parentNode.querySelector(':scope > .tflt-status[data-for="'+table.dataset.tfltId+'"]')){
    var status=document.createElement('div');
    status.className='tflt-status hidden'; status.dataset.for=table.dataset.tfltId;
    table.parentNode.insertBefore(status,table.nextSibling);
  }
  table.dataset.tflt='1';
  tfltApply(table);
  return true;
}
function tfltScan(){
  if(!tfltGeneral()){ tfltClosePop(); return; }
  var seen={};
  document.querySelectorAll('#page table,#modalRoot table').forEach(function(table){
    var head=tfltHead(table); if(!head) return;
    var base=[S.page||'',tfltTitle(table),[].slice.call(head.cells).map(function(c){return tfltText(c);}).join('|')].join('::');
    var occ=seen[base]||0; seen[base]=occ+1;
    if(tfltEligible(table)) tfltEnhance(table,occ);
  });
}
function tfltSchedule(){
  clearTimeout(TFLT_SCAN_T); TFLT_SCAN_T=setTimeout(tfltScan,80);
}
if(window.MutationObserver){
  var tfltObs=new MutationObserver(function(muts){
    if(muts.some(function(m){return !(m.target.closest&&m.target.closest('.tflt-pop,.tflt-status')); })) tfltSchedule();
  });
  document.addEventListener('DOMContentLoaded',function(){
    ['page','modalRoot'].forEach(function(id){ var el=document.getElementById(id); if(el) tfltObs.observe(el,{childList:true,subtree:true}); });
    tfltSchedule();
  });
}

/* ================== DATA ================== */
function loadMonth(m){
  loading(true,'Memuat data…');
  return run('apiMonthData',S.token,m).then(function(d){
    S.data=d; prepare(); loading(false);
    var sel=$('#monthSel'); sel.innerHTML=(d.months.length?d.months:[d.month]).map(function(x){return '<option value="'+esc(x)+'"'+(x===d.month?' selected':'')+'>'+monthName(x)+'</option>';}).join('');
    $('#metaInfo').innerHTML='Periode aktif: <b>'+monthName(d.periode)+'</b>'+(d.updated?'<br>Update '+d.updated:'');
    if(S.page.indexOf('fu-')!==0) render();
  }).catch(fail);
}
$('#monthSel').onchange=function(){loadMonth(this.value);};

/** Siapkan struktur hitung di sisi browser. */
function prepare(){
  var d=S.data, N=d.daysInMonth||31;
  var U=d.units.map(function(u,i){return {i:i,c:u[0],j:u[1]||'',o:u[2]||'',t:u[3]||'',days:{},s:0,a:0,devDays:0};});
  var D=[]; for(var k=1;k<=N;k++) D[k]={s:0,a:0,us:0,ua:0,inc:0,incList:[],trx:0,rawS:0,rawA:0,mt:0,bS:0,bA:0};
  d.ud.forEach(function(r){var u=U[r[0]],x=D[r[1]]; if(!u||!x) return; u.days[r[1]]=[r[2],r[3]]; u.s+=r[2]; u.a+=r[3];
    x.s+=r[2]; x.a+=r[3]; if(r[2]>0) x.us++; if(r[3]!==0) x.ua++; if(Math.round(r[2]-r[3])!==0){x.inc++;x.incList.push(r[0]);u.devDays++;}});
  d.har.forEach(function(h){var x=D[h[0]]; if(!x) return; x.trx=h[1]; x.rawS=h[2]; x.rawA=h[3]; x.mt=h[4];});
  // belum: kelompokkan per sumber + kode asli
  var B={};
  d.belum.forEach(function(b){var x=D[b[0]]; if(x){ if(b[1]==='SS6') x.bS+=b[5]; else x.bA+=b[5]; }
    var k=b[1]+'|'+b[2]; var g=B[k]||(B[k]={src:b[1],asli:b[2],hasil:b[3],trx:0,lit:0,d1:99,d2:0,days:{}});
    g.trx+=b[4]; g.lit+=b[5]; g.d1=Math.min(g.d1,b[0]); g.d2=Math.max(g.d2,b[0]); g.days[b[0]]=(g.days[b[0]]||0)+b[5];});
  // FT
  var MT={}; d.maintank.forEach(function(x){MT[x.toUpperCase()]=1;});
  var F={};
  d.fd.forEach(function(r){var g=F[r[0]]||(F[r[0]]={gs:r[0],mt:!!MT[String(r[0]).toUpperCase()],days:{},s:0,a:0}); g.days[r[1]]=[r[2],r[3]]; g.s+=r[2]; g.a+=r[3];});
  S.U=U; S.D=D; S.N=N; S.B=Object.keys(B).map(function(k){return B[k];}).sort(function(a,b){return Math.abs(b.lit)-Math.abs(a.lit);});
  S.F=Object.keys(F).map(function(k){return F[k];}).sort(function(a,b){return String(a.gs).localeCompare(String(b.gs),'id',{numeric:true});});
  var pend=S.B.filter(function(g){return !S.saved[g.src+'|'+g.asli];}).length;
  [$('#belumBadge'),$('#belumBadgeNav')].forEach(function(bd){ if(bd){ bd.textContent=pend; bd.classList.toggle('hidden',!pend); } }); ptabsRender();
}

/* ================== NAV ================== */
$('#tabs').addEventListener('click',function(e){
  var gh=e.target.closest('.ng-h'); if(gh){ var ng0=gh.closest('.ng'); ng0.classList.toggle('closed'); gh.setAttribute('aria-expanded',ng0.classList.contains('closed')?'false':'true'); return; }
  var h=e.target.closest('.tg-h'); if(h){ var tg=h.closest('.tg'), cur=tg.querySelector('.tg-pages button.on:not(.hidden)'), first=tg.querySelector('.tg-pages button[data-p]:not(.hidden)');
    var t=cur||first; if(t) goPage(t.dataset.p); return; }
  var b=e.target.closest('button[data-p]'); if(b) goPage(b.dataset.p); });
if($('#ptabs')) $('#ptabs').addEventListener('click',function(e){ var b=e.target.closest('button[data-pt]'); if(b) goPage(b.dataset.pt); });
$('#hamBtn').onclick=function(){ var a=$('#app'); if(window.innerWidth<=900) a.classList.toggle('sb-on'); else a.classList.toggle('sb-off'); };
$('#sbBack').onclick=function(){ $('#app').classList.remove('sb-on'); };
function goPage(p){
  if(!modeOk(p)) return;
  var b=document.querySelector('#tabs button[data-p="'+p+'"]'); if(!b) return;
  document.querySelectorAll('#tabs button[data-p]').forEach(function(x){x.classList.toggle('on',x===b);});
  var ng=b.closest('.ng'), tg=b.closest('.tg');
  document.querySelectorAll('#tabs .ng').forEach(function(x){x.classList.toggle('cur',x===ng);});
  if(ng&&ng.classList.contains('closed')){ ng.classList.remove('closed'); var gh2=ng.querySelector('.ng-h'); if(gh2) gh2.setAttribute('aria-expanded','true'); }
  document.querySelectorAll('#tabs .tg').forEach(function(x){x.classList.toggle('cur',x===tg);});
  var m=b.dataset.m; S.module=m;
  document.querySelectorAll('.m-presisi').forEach(function(x){x.classList.toggle('hidden',m==='fuel');});
  var parts=[]; if(ng&&(!tg||tg.dataset.l!==ng.dataset.l)) parts.push(ng.dataset.l); if(tg) parts.push(tg.dataset.l);
  var name=tabLabel(b);
  $('#crumb').innerHTML=parts.map(function(x){return esc(x)+' › ';}).join('')+'<b>'+esc(name)+'</b>';
  var same=S.page===p;
  $('#app').classList.remove('sb-on'); S.page=p; window.scrollTo(0,0); ptabsRender();
  if(same&&S.token){ rcClear(); F.init=null; F.units=null; F.gl=null; $('#page').innerHTML='<div class="empty">Memuat ulang data…</div>';
    run('apiFuelRefresh',S.token).catch(function(){}).then(function(){ if(S.page===p) render(); }); return; }   // klik menu yang sama = refresh data
  render();
}
function render(){
  if(S.page==='dash'){ pgDash(); return; }
  if(S.page.indexOf('tp-')===0){ pgTrack(); return; }
  if(S.page.indexOf('fu-')===0){ fuRender(S.page); return; }
  if(!S.data) return;
  var p=S.page, el=$('#page');
  if(p==='bulanan') el.innerHTML=pgBulanan();
  else if(p==='daily') el.innerHTML=pgDaily();
  else if(p==='ft') el.innerHTML=pgFT();
  else if(p==='unit') el.innerHTML=pgUnit();
  else if(p==='belum') el.innerHTML=pgBelum();
  else if(p==='master') { el.innerHTML='<div class="empty">Memuat master unit…</div>'; loadMaster().then(function(){ if(S.page==='master') {el.innerHTML=pgMaster(); bindMaster();} }); return; }
  else if(p==='upload') { el.innerHTML=pgUpload(); bindUpload(); return; }
  bindPage(p);
}

/* ================== PRESISI BULANAN ================== */
function pgBulanan(){
  var U=S.U, D=S.D, N=S.N, tS=0,tA=0,dayAct=0,dayOk=0,rawS=0,rawA=0;
  for(var k=1;k<=N;k++){var x=D[k]; tS+=x.s; tA+=x.a; rawS+=x.rawS; rawA+=x.rawA; if(x.s||x.a){dayAct++; if(Math.round(x.s-x.a)===0) dayOk++;}}
  var act=U.filter(function(u){return u.s||u.a;}), uOk=act.filter(function(u){return Math.round(u.s-u.a)===0&&u.devDays===0;}).length;
  var belLit=S.B.reduce(function(a,g){return a+g.lit;},0);
  var jen={}; act.forEach(function(u){var k=u.j||'(BELUM ADA JENIS)'; var g=jen[k]||(jen[k]={n:0,ok:0,s:0,a:0}); g.n++; g.s+=u.s; g.a+=u.a; if(Math.round(u.s-u.a)===0&&u.devDays===0) g.ok++;});
  var jRows=Object.keys(jen).sort(function(a,b){return jen[b].s-jen[a].s;}).map(function(k){var g=jen[k];
    return '<tr><td>'+esc(k)+'</td><td class="r num">'+g.n+'</td><td class="r num">'+g.ok+'</td><td class="r num">'+n0(g.s)+'</td><td class="r num">'+n0(g.a)+'</td><td class="r">'+dev(g.s-g.a)+'</td><td class="c">'+lvlBar(g.n?g.ok/g.n:0)+pct(g.ok,g.n)+'</td></tr>';}).join('');
  var last=0; for(var d=1;d<=N;d++) if(D[d].s||D[d].a) last=d; var lb=[], vS=[], vA=[]; for(var e=1;e<=last;e++){ lb.push(String(e)); vS.push(D[e].s); vA.push(D[e].a); }
  var ser=[{name:'SS6',cls:'ch-s1',vals:vS},{name:'SAP',cls:'ch-s2',vals:vA}];
  return pageH('Ringkasan presisi · '+monthName(S.data.month),'',pMonthTool())+
  '<div class="kpis k4">'+
   kpiU('Hari presisi',dayOk+' / '+dayAct,'hari','total harian SS6 = SAP',dayOk===dayAct?'ok':'bad')+
   kpiU('Gap SS6 − SAP',n0(tS-tA),'L','SS6 '+n0(tS)+' · SAP '+n0(tA)+' ('+pct(tA,tS)+')',Math.round(tS-tA)===0?'ok':'bad')+
   kpiU('Unit presisi',uOk+' / '+act.length,'unit','tanpa selisih di semua hari',uOk===act.length?'ok':'bad')+
   kpiU('Belum di list',String(S.B.length),'kode',n0(belLit)+' liter belum terbaca',S.B.length?'warn':'ok')+
  '</div>'+
  (last?uiCC('SS6 vs SAP per hari','liter · 1–'+last+' '+monthName(S.data.month),chLegend(ser),svgBars(lb,ser,{noLegend:1})):'')+
  '<div class="card tc"><h3>Rekap per jenis unit</h3><div class="tbl-wrap u-h340"><table><thead><tr><th>Jenis Unit</th><th>Unit aktif</th><th>Unit presisi</th><th>SS6</th><th>SAP</th><th>DEV</th><th>% Presisi</th></tr></thead><tbody>'+(jRows||'<tr><td colspan="7" class="empty">Belum ada data</td></tr>')+'</tbody></table></div></div>'+
  '<div class="card tc'+tcCls('bl')+'"><h3><span>Presisi per unit</span><span class="tools">'+tcBtn('bl')+'</span></h3><div class="tb-bar">'+unitTools('bl')+'</div><div class="tbl-wrap" id="blTbl"></div></div>';
}
/* round 3: a small level bar in front of a % (no text, so Export keeps the same cell) */
function lvlBar(p){ p=Math.max(0,Math.min(1,p||0)); return '<span class="lvl" aria-hidden="true"><i class="ch-s1" style="width:'+(p*100).toFixed(0)+'%"></i></span>'; }
function kpi(l,v,s,cls){return '<div class="kpi '+(cls||'')+'"><div class="l">'+l+'</div><div class="v">'+v+'</div><div class="s">'+s+'</div></div>';}
/* ===== periode / rentang tanggal presisi ===== */
function daysIn(m){ return new Date(Number(m.slice(0,4)),Number(m.slice(5,7)),0).getDate(); }
function pMonthTool(){ return '<input type="month" class="pM" value="'+S.data.month+'" title="Pilih bulan">'; }
function bindPM(){ document.querySelectorAll('#page .pM').forEach(function(x){ x.onchange=function(){ if(this.value&&this.value!==S.data.month){ S.rng=null; loadMonth(this.value); } }; }); }
function curRng(){ var m=S.data.month; if(S.rng&&S.rng[0].slice(0,7)===m) return S.rng; return [m+'-01',m+'-'+p2(S.N)]; }
function rngK(){ var r=curRng(); return [Number(r[0].slice(8,10)),Number(r[1].slice(8,10))]; }
function rngTool(id){ var r=curRng(); return '<span class="rng"><input type="date" id="'+id+'A" value="'+r[0]+'"><span>s/d</span><input type="date" id="'+id+'B" value="'+r[1]+'"></span>'; }
function bindRng(id,cb){ var A=$('#'+id+'A'),B=$('#'+id+'B'); if(!A) return;
  var ch=function(){ var a=A.value,b=B.value; if(!a) return; var m=a.slice(0,7);
    if(!b||b.slice(0,7)!==m) b=m+'-'+p2(daysIn(m)); if(b<a) b=a; B.value=b; S.rng=[a,b];
    if(m!==S.data.month) loadMonth(m); else cb(); };
  A.onchange=ch; B.onchange=ch; }
function sumRng(days){ var k=rngK(),s=0,a=0,dd=0; for(var i=k[0];i<=k[1];i++){ var v=days[i]; if(v){ s+=v[0]; a+=v[1]; if(Math.round(v[0]-v[1])) dd++; } } return [s,a,dd]; }
function unitTools(id){
  var js={},os={}; S.U.forEach(function(u){if(u.j) js[u.j]=1; if(u.o) os[u.o]=1;});
  var opt=function(o){return Object.keys(o).sort().map(function(x){return '<option>'+esc(x)+'</option>';}).join('');};
  return '<span class="tools"><input id="'+id+'Q" class="q" placeholder="Cari kode unit…">'+(id==='bl'?rngTool('bl'):'')+
   '<select id="'+id+'J"><option value="">Semua jenis</option>'+opt(js)+'</select>'+
   '<select id="'+id+'O"><option value="">Semua owner</option>'+opt(os)+'</select>'+
   '<select id="'+id+'S"><option value="aktif">Unit aktif</option><option value="bad">Tidak presisi</option><option value="ok">Presisi</option><option value="all">Semua unit</option></select></span>';
}
function filterUnits(id,getSA){
  var q=($('#'+id+'Q')||{}).value||'', j=($('#'+id+'J')||{}).value||'', o=($('#'+id+'O')||{}).value||'', st=($('#'+id+'S')||{}).value||'aktif';
  q=q.trim().toUpperCase();
  return S.U.map(function(u){var sa=getSA(u); return {u:u,s:sa[0],a:sa[1],dd:sa[2]};}).filter(function(x){var u=x.u;
    if(q && u.c.toUpperCase().indexOf(q)<0) return false;
    if(j && u.j!==j) return false; if(o && u.o!==o) return false;
    var active=x.s||x.a, ok=Math.round(x.s-x.a)===0&&!x.dd;
    if(st==='aktif'&&!active) return false; if(st==='bad'&&(ok||!active)) return false; if(st==='ok'&&(!ok||!active)) return false;
    return true;}).sort(function(a,b){return Math.abs(b.s-b.a)-Math.abs(a.s-a.a)||b.s-a.s;});
}
function renderBl(){
  var rows=filterUnits('bl',function(u){return sumRng(u.days);});
  var tS=0,tA=0, html=rows.slice(0,800).map(function(x,i){var u=x.u; tS+=x.s; tA+=x.a;
    var st=(!x.s&&!x.a)?chip('-','mute'):(Math.round(x.s-x.a)===0&&!x.dd?chip('PRESISI','ok'):(Math.round(x.s-x.a)===0?chip('TOTAL PRESISI, HARIAN BEDA','warn'):chip('TIDAK PRESISI','bad')));
    return '<tr class="click" data-u="'+u.i+'"><td class="c">'+(i+1)+'</td><td><b>'+esc(u.c)+'</b></td><td>'+esc(u.j)+'</td><td>'+esc(u.o)+'</td><td>'+esc(u.t)+'</td><td class="r num">'+n0(x.s)+'</td><td class="r num">'+n0(x.a)+'</td><td class="r">'+dev(x.s-x.a)+'</td><td class="c num">'+(x.dd||'-')+'</td><td class="c">'+st+'</td></tr>';}).join('');
  $('#blTbl').innerHTML='<table><thead><tr><th>NO</th><th>CODE UNIT</th><th>JENIS UNIT</th><th>OWNER</th><th>TYPE/MODEL</th><th>SS6</th><th>SAP</th><th>DEV</th><th>Hari selisih</th><th>Status</th></tr></thead><tbody>'+
    (html||'<tr><td colspan="10" class="empty">Tidak ada unit sesuai filter</td></tr>')+'</tbody><tfoot><tr><td colspan="5">TOTAL ('+rows.length+' unit'+(rows.length>800?', tampil 800':'')+')</td><td class="r num">'+n0(tS)+'</td><td class="r num">'+n0(tA)+'</td><td class="r">'+dev(tS-tA)+'</td><td colspan="2"></td></tr></tfoot></table>';
  tcOpt($('#blTbl table'),[4]);
}

/* ================== DAILY ================== */
function pgDaily(){
  var D=S.D,N=S.N,rows='',T={trx:0,s:0,a:0}, td=fuToday(), tk=td.slice(0,7)===S.data.month?Number(td.slice(8,10)):0, nZr=0;
  for(var k=1;k<=N;k++){var x=D[k], g=x.s-x.a, has=x.s||x.a, zr=!has&&!x.trx&&!x.rawS&&!x.rawA; if(zr) nZr++;
    T.trx+=x.trx; T.s+=x.s; T.a+=x.a;
    var inp=!has?'-':(Math.round(g)===0&&x.inc===0?'PRESISI PENUH':(Math.round(g)===0?'TOTAL PRESISI, ADA UNIT KETUKAR':(x.inc===0?'CEK':'TOTAL & UNIT BELUM SESUAI')));
    var inpC=inp==='PRESISI PENUH'?'ok':(inp==='-'?'mute':(inp.indexOf('TOTAL PRESISI')===0?'warn':'bad'));
    var lost=Math.round(x.bS)!==0||Math.round(x.bA)!==0;
    var val=!has&&!x.rawS&&!x.rawA?chip('-','mute'):(lost?chip('ADA BELUM DI LIST','bad'):chip('DATA LENGKAP','ok'));
    // today's row is still running (SAP comes later): on screen it reads "Hari berjalan"; the status text stays in the cell for Export
    var st=stChip(x.s,x.a), run=k===tk&&has&&!Math.round(x.a);
    if(run) st='<span class="chip mute run" title="Hari berjalan: SAP hari ini belum lengkap. Status data: TIDAK PRESISI" aria-label="Hari berjalan"><span class="run-v">TIDAK PRESISI</span></span>';
    rows+='<tr class="click'+(zr?' zr':'')+'" data-d="'+k+'"><td>'+dayLabel(k)+'</td><td class="r num">'+n0(x.trx)+'</td><td class="r num">'+n0(x.us)+'</td><td class="r num">'+n0(x.ua)+'</td><td class="r num">'+n0(x.s)+'</td><td class="r num">'+n0(x.a)+'</td><td class="r">'+dev(g)+'</td><td class="c">'+(x.s?pct(x.a,x.s):'-')+'</td><td class="c">'+st+'</td><td class="c num">'+(x.inc||'-')+'</td><td class="c">'+chip(inp,inpC)+'</td><td class="c">'+val+'</td></tr>';
  }
  var zl='Tampilkan '+nZr+' hari tanpa data';
  return pageH('Presisi harian · '+monthName(S.data.month),'SS6 vs SAP per hari. Klik baris untuk rincian unit.',pMonthTool())+
   '<div class="card tc mv-c'+tcCls('pd')+'"><h3><span>Rekap harian</span><span class="tools">'+(nZr?'<button type="button" class="btn ghost sm" data-zr="'+zl+'" data-zr-hide="Sembunyikan hari tanpa data">'+zl+'</button>':'')+tcBtn('pd')+'</span></h3><div class="tbl-wrap"><table><thead><tr><th>Tanggal</th><th>Jumlah Transaksi</th><th>Jml Unit SS6</th><th>Jml Unit SAP</th><th>Total SS6</th><th>Total SAP</th><th>GAP</th><th>% SAP/SS6</th><th>Status</th><th>Incorrect Units</th><th>Status Inputan</th><th>Validasi Data</th></tr></thead><tbody>'+rows+
   '</tbody><tfoot><tr><td>TOTAL</td><td class="r num">'+n0(T.trx)+'</td><td></td><td></td><td class="r num">'+n0(T.s)+'</td><td class="r num">'+n0(T.a)+'</td><td class="r">'+dev(T.s-T.a)+'</td><td class="c">'+pct(T.a,T.s)+'</td><td colspan="4"></td></tr></tfoot></table></div>'+
   '<div class="note">“ADA BELUM DI LIST” = ada liter yang belum masuk unit (cek Unit Bermasalah).'+(tk?' “Hari berjalan” = SAP hari ini belum lengkap.':'')+'</div></div>';
}
function openDay(k){
  var x=S.D[k], U=S.U, dAct=0, dOk=0;
  U.forEach(function(u){var v=u.days[k]; if(v&&(v[0]||v[1])){dAct++; if(Math.round(v[0]-v[1])===0) dOk++;}});
  var inc=x.incList.map(function(i){return U[i];}).sort(function(a,b){var da=a.days[k],db=b.days[k];return Math.abs(db[0]-db[1])-Math.abs(da[0]-da[1]);});
  var r1=inc.map(function(u){var v=u.days[k];return '<tr class="click" data-u="'+u.i+'"><td><b>'+esc(u.c)+'</b></td><td>'+esc(u.j)+'</td><td>'+esc(u.o)+'</td><td class="r num">'+n0(v[0])+'</td><td class="r num">'+n0(v[1])+'</td><td class="r">'+dev(v[0]-v[1])+'</td></tr>';}).join('');
  var bl=S.B.filter(function(g){return g.days[k];});
  var r2=bl.map(function(g){return '<tr><td>'+chip(g.src,g.src==='SS6'?'warn':'mute')+'</td><td class="mono">'+esc(g.asli)+'</td><td class="r num">'+n0(g.days[k])+'</td></tr>';}).join('');
  modal('Rincian '+dayLabel(k),
    '<div class="kpis">'+kpi('SS6',n0(x.s),'liter')+kpi('SAP',n0(x.a),'liter')+kpi('GAP',n0(x.s-x.a),'SS6 − SAP',Math.round(x.s-x.a)?'bad':'ok')+kpi('% Presisi',pct(dOk,dAct),dOk+' / '+dAct+' unit presisi',dOk===dAct?'ok':'bad')+'</div>'+
    '<div class="card"><h3>Unit selisih ('+inc.length+')</h3><div class="tbl-wrap u-h320"><table><thead><tr><th>Unit</th><th>Jenis</th><th>Owner</th><th>SS6</th><th>SAP</th><th>DEV</th></tr></thead><tbody>'+(r1||'<tr><td colspan="6" class="empty">Tidak ada unit selisih 👍</td></tr>')+'</tbody></table></div></div>'+
    '<div class="card"><h3>Unit belum di list ('+bl.length+')</h3><div class="tbl-wrap u-h240"><table><thead><tr><th>Sumber</th><th>Kode</th><th>Liter</th></tr></thead><tbody>'+(r2||'<tr><td colspan="3" class="empty">Semua unit sudah ada di list</td></tr>')+'</tbody></table></div></div>');
  $('#modalRoot').querySelectorAll('tr[data-u]').forEach(function(tr){tr.onclick=function(){openUnit(Number(tr.dataset.u));};});
}

/* ================== PER FT ================== */
function dayOptions(id){var o='<option value="0">Semua tanggal</option>'; for(var k=1;k<=S.N;k++) if(S.D[k].s||S.D[k].a||S.D[k].rawS||S.D[k].rawA) o+='<option value="'+k+'">'+dayLabel(k)+'</option>'; return '<select id="'+id+'">'+o+'</select>';}
function pgFT(){
  return pageH('Presisi per tangki · '+monthName(S.data.month),'SS6 vs SAP per FT / gas station. Klik baris untuk rincian harian.',rngTool('ft'))+'<div id="ftBody"></div>';
}
function renderFT(){
  var get=function(g){return sumRng(g.days);};
  var tbl=function(list,title,mt){var tS=0,tA=0, any=list.some(function(g){ var v=get(g); return v[0]||v[1]; });
    if(mt&&!any) return '<div class="card"><h3>'+title+'</h3>'+uiEmpty('Belum ada penerimaan maintank di SS6 / SAP','')+'</div>';
    var rows=list.map(function(g){var v=get(g); if(!v[0]&&!v[1]) return ''; tS+=v[0]; tA+=v[1];
      return '<tr class="click" data-g="'+esc(g.gs)+'"><td><b>'+esc(g.gs||'(kosong)')+'</b></td><td class="r num">'+n0(v[0])+'</td><td class="r num">'+n0(v[1])+'</td><td class="r">'+dev(v[0]-v[1])+'</td><td class="c">'+(mt?chip('PENERIMAAN','mute'):stChip(v[0],v[1]))+'</td></tr>';}).join('');
    return '<div class="card"><h3>'+title+'</h3><div class="tbl-wrap"><table><thead><tr><th>Gas Station</th><th>SS6</th><th>SAP</th><th>DEV</th><th>Status</th></tr></thead><tbody>'+(rows||'<tr><td colspan="5" class="empty">Tidak ada data</td></tr>')+
      '</tbody><tfoot><tr><td>TOTAL</td><td class="r num">'+n0(tS)+'</td><td class="r num">'+n0(tA)+'</td><td class="r">'+dev(tS-tA)+'</td><td></td></tr></tfoot></table></div></div>';};
  $('#ftBody').innerHTML=tbl(S.F.filter(function(g){return !g.mt;}),'Fuel Truck / Gas Station',false)+tbl(S.F.filter(function(g){return g.mt;}),'Maintank (penerimaan)',true);
  $('#ftBody').querySelectorAll('tr[data-g]').forEach(function(tr){tr.onclick=function(){openFT(tr.dataset.g);};});
}
function openFT(gs){
  var g=S.F.filter(function(x){return String(x.gs)===gs;})[0]; if(!g) return;
  var rows='',tS=0,tA=0; for(var k=1;k<=S.N;k++){var v=g.days[k]; if(!v) continue; tS+=v[0]; tA+=v[1];
    rows+='<tr><td>'+dayLabel(k)+'</td><td class="r num">'+n0(v[0])+'</td><td class="r num">'+n0(v[1])+'</td><td class="r">'+dev(v[0]-v[1])+'</td><td class="c">'+(g.mt?chip('PENERIMAAN','mute'):stChip(v[0],v[1]))+'</td></tr>';}
  modal('Gas Station '+gs,'<div class="tbl-wrap"><table><thead><tr><th>Tanggal</th><th>SS6</th><th>SAP</th><th>DEV</th><th>Status</th></tr></thead><tbody>'+(rows||'<tr><td colspan="5" class="empty">Tidak ada data</td></tr>')+'</tbody><tfoot><tr><td>TOTAL</td><td class="r num">'+n0(tS)+'</td><td class="r num">'+n0(tA)+'</td><td class="r">'+dev(tS-tA)+'</td><td></td></tr></tfoot></table></div>');
}

/* ================== PER UNIT ================== */
function pgUnit(){
  return pageH('Presisi per unit · '+monthName(S.data.month),'SS6 vs SAP per unit. Klik baris untuk rincian dan transaksi.',rngTool('un'))+
    '<div class="card tc'+tcCls('un')+'"><h3><span>Daftar unit</span><span class="tools">'+tcBtn('un')+'<button type="button" class="btn ghost sm xp" id="unXlsAll" title="Satu file: SUMMARY, DETAIL SS6, DETAIL SAP — hanya transaksi yang belum ada di SS6 atau SAP">⬇ Export</button></span></h3><div class="tb-bar">'+unitTools('un')+'</div><div class="tbl-wrap" id="unTbl"></div></div>';
}
function renderUnit(){
  var rows=filterUnits('un',function(u){ return sumRng(u.days); });
  var tS=0,tA=0, html=rows.slice(0,800).map(function(x,i){var u=x.u; tS+=x.s; tA+=x.a;
    return '<tr class="click" data-u="'+u.i+'"><td class="c">'+(i+1)+'</td><td><b>'+esc(u.c)+'</b></td><td>'+esc(u.j)+'</td><td>'+esc(u.o)+'</td><td>'+esc(u.t)+'</td><td class="r num">'+n0(x.s)+'</td><td class="r num">'+n0(x.a)+'</td><td class="r">'+dev(x.s-x.a)+'</td><td class="c">'+stChip(x.s,x.a)+'</td></tr>';}).join('');
  $('#unTbl').innerHTML='<table><thead><tr><th>NO</th><th>CODE UNIT</th><th>JENIS UNIT</th><th>OWNER</th><th>TYPE/MODEL</th><th>SS6</th><th>SAP</th><th>DEV</th><th>Status</th></tr></thead><tbody>'+
   (html||'<tr><td colspan="9" class="empty">Tidak ada unit sesuai filter</td></tr>')+'</tbody><tfoot><tr><td colspan="5">TOTAL ('+rows.length+' unit)</td><td class="r num">'+n0(tS)+'</td><td class="r num">'+n0(tA)+'</td><td class="r">'+dev(tS-tA)+'</td><td></td></tr></tfoot></table>';
  tcOpt($('#unTbl table'),[3,4]);
}
function openUnit(i){
  var u=S.U[i], rows='', tS=0,tA=0;
  for(var k=1;k<=S.N;k++){var v=u.days[k]; if(!v) continue; tS+=v[0]; tA+=v[1];
    rows+='<tr><td>'+dayLabel(k)+'</td><td class="r num">'+n0(v[0])+'</td><td class="r num">'+n0(v[1])+'</td><td class="r">'+dev(v[0]-v[1])+'</td><td class="c">'+stChip(v[0],v[1])+'</td><td class="c"><button class="btn ghost sm" data-tx="'+k+'">Transaksi</button></td></tr>';}
  modal(u.c+' · '+(u.j||'-')+' · '+(u.o||'-'),
    '<div class="kpis">'+kpi('SS6',n0(tS),'liter sebulan')+kpi('SAP',n0(tA),'liter sebulan')+kpi('DEV',n0(tS-tA),'',Math.round(tS-tA)?'bad':'ok')+kpi('Type',esc(u.t||'-'),'')+'</div>'+
    '<div class="tbl-wrap u-h300"><table><thead><tr><th>Tanggal</th><th>SS6</th><th>SAP</th><th>DEV</th><th>Status</th><th></th></tr></thead><tbody>'+(rows||'<tr><td colspan="6" class="empty">Tidak ada transaksi bulan ini</td></tr>')+'</tbody></table></div><div id="txBox"></div>',
    '<span class="sp"></span><button type="button" class="btn acc" id="unXls" title="Satu file: SUMMARY, DETAIL SS6, DETAIL SAP">⬇ Export transaksi sebulan</button>');
  $('#unXls').onclick=function(){ txXls(u.c,dayKey(1),dayKey(S.N)); };
  $('#modalRoot').querySelectorAll('[data-tx]').forEach(function(b){b.onclick=function(){loadTx(u.c,Number(b.dataset.tx));};});
}
function loadTx(code,k){
  var box=$('#txBox'); box.innerHTML='<div class="empty">Memuat transaksi…</div>';
  run('apiTransactions',S.token,code,dayKey(k)).then(function(r){
    var a=r.ss6.map(function(x){return '<tr><td class="mono">'+esc(x[0])+'</td><td>'+esc(x[1])+'</td><td class="c">'+esc(x[2])+'</td><td class="c">'+esc(x[3])+'</td><td class="r num">'+n0(x[4])+'</td><td class="c">'+esc(x[5])+'</td><td>'+esc(x[6])+'</td></tr>';}).join('');
    var b=r.sap.map(function(x){return '<tr><td class="mono">'+esc(x[0])+'</td><td class="c">'+esc(x[1])+'</td><td class="c">'+esc(x[2])+'</td><td>'+esc(x[3])+'</td><td>'+esc(x[4])+'</td><td>'+esc(x[5])+'</td><td class="c">'+esc(x[6])+'</td><td class="r num">'+n0(x[7])+'</td></tr>';}).join('');
    box.innerHTML='<div class="xp-bar u-mt14"><button type="button" class="btn ghost sm" id="txXls" title="Satu file: SUMMARY, DETAIL SS6, DETAIL SAP">⬇ Export '+dayLabel(k)+' (summary + SS6 + SAP)</button></div>'+
     '<div class="card" data-noxp><h3>SS6 · '+dayLabel(k)+' ('+r.ss6.length+')</h3><div class="tbl-wrap u-h220"><table><thead><tr><th>Transaction ID</th><th>Unit</th><th>Shift</th><th>Time</th><th>Vol</th><th>Gas Station</th><th>FM</th></tr></thead><tbody>'+(a||'<tr><td colspan="7" class="empty">-</td></tr>')+'</tbody></table></div></div>'+
     '<div class="card" data-noxp><h3>SAP · '+dayLabel(k)+' ('+r.sap.length+')</h3><div class="tbl-wrap u-h220"><table><thead><tr><th>Material Doc</th><th>Mvt</th><th>SLoc</th><th>Order</th><th>Text</th><th>Reference</th><th>Time</th><th>Qty</th></tr></thead><tbody>'+(b||'<tr><td colspan="8" class="empty">-</td></tr>')+'</tbody></table></div></div>';
    $('#txXls').onclick=function(){ txXls(code,dayKey(k),dayKey(k)); };
  }).catch(function(e){box.innerHTML='<div class="err">'+esc(e.message)+'</div>';});
}
/* Export transaksi: one file with sheets SUMMARY, DETAIL SS6 and DETAIL SAP, built by the server
   (txExportSheets for one unit, txExportUnitsSheets for the Presisi per unit list) */
function txWrite(r){
  var wb=XLSX.utils.book_new();
  ['SUMMARY','DETAIL SS6','DETAIL SAP'].forEach(function(n){ var aoa=r.sheets[n], ws=XLSX.utils.aoa_to_sheet(aoa), w=[];
    aoa.forEach(function(row){ row.forEach(function(v,i){ var l=String(v==null?'':v).length; w[i]=Math.min(40,Math.max(w[i]||8,l+2)); }); });
    ws['!cols']=w.map(function(x){return {wch:x};}); XLSX.utils.book_append_sheet(wb,ws,n); });
  XLSX.writeFile(wb,r.nama+'.xlsx'); loading(false); toast('Export: '+r.nama+'.xlsx'); }
function txXls(code,from,to){
  loading(true,'Menyiapkan export transaksi…');
  run('apiTransactionsExport',S.token,code,from,to).then(txWrite).catch(fail);
}
/* the Daftar unit list of Presisi per unit: the units as filtered on screen, for the chosen range (server keeps only transactions without a pair) */
function txXlsUnits(){
  txXlsList(filterUnits('un',function(u){ return sumRng(u.days); }).map(function(x){ return x.u.c; }));
}
/* Berita Acara > Presisi pengeluaran SAP SS6 (unit): every unit with SS6 or SAP in the chosen range */
function txXlsPP(){
  txXlsList(S.U.filter(function(u){ var v=sumRng(u.days); return v[0]||v[1]; }).map(function(u){ return u.c; }));
}
function txXlsList(codes){
  var r=curRng();
  if(!codes.length){ toast('Tidak ada unit sesuai filter'); return; }
  loading(true,'Menyiapkan export '+codes.length+' unit…');
  run('apiTransactionsExportUnits',S.token,r[0],r[1],codes).then(txWrite).catch(fail);
}

/* ================== UNIT BELUM DI LIST ================== */
function pgBelum(){
  var adm=S.user.role==='ADMIN';
  var rows=S.B.map(function(g,i){var done=S.saved[g.src+'|'+g.asli];
    return '<tr><td class="c">'+(i+1)+'</td><td class="c">'+chip(g.src,g.src==='SS6'?'warn':'mute')+'</td><td class="mono"><b>'+esc(g.asli)+'</b></td><td class="mono">'+esc(g.hasil)+'</td><td class="r num">'+n0(g.trx)+'</td><td class="r num">'+n0(g.lit)+'</td><td class="c">'+(g.d1===g.d2?g.d1:g.d1+' – '+g.d2)+'</td><td class="c">'+
      (done?chip('TERSIMPAN → '+done,'ok'):(adm?'<button class="btn acc sm" data-b="'+i+'">Update</button>':chip('BELUM','bad')))+'</td></tr>';}).join('');
  var pend=S.B.filter(function(g){ return !S.saved[g.src+'|'+g.asli]; }).length, lit=S.B.reduce(function(a,g){ return a+g.lit; },0);
  return pageH('Unit bermasalah · '+monthName(S.data.month),'Kode SS6 / SAP yang belum ada di Master Unit.',pMonthTool())+
   (S.B.length?'<div class="kpis k2">'+kpiU('Belum di list',String(pend),'kode',(pend<S.B.length?(S.B.length-pend)+' sudah di-update, menunggu hitung ulang':'belum ada yang di-update'),pend?'warn':'ok')+kpiU('Liter belum terbaca',n0(lit),'L','dari '+S.B.length+' kode SS6 / SAP')+'</div>':'')+
   '<div class="card tc"><h3><span>Kode belum di Master Unit</span><span class="tools">'+(adm?'':'<small class="mu">Update hanya oleh admin</small>')+'</span></h3><div class="tbl-wrap"><table><thead><tr><th>NO</th><th>Sumber</th><th>Kode SS6 / SAP</th><th>Terbaca sebagai</th><th>Trx</th><th>Liter</th><th>Tanggal</th><th>Aksi</th></tr></thead><tbody>'+
   (rows||'<tr><td colspan="8" class="empty">Semua unit sudah ada di list</td></tr>')+'</tbody></table></div></div>';
}

/* ================== FORM UNIT (dipakai Belum di List & Master) ================== */
function unitForm(init,opts){
  opts=opts||{};
  loadMaster().then(function(){
    var M=S.master, js={},os={},std={},k1s={},k2s={};
    M.forEach(function(r){if(r[1])js[r[1]]=1; if(r[2])os[r[2]]=1; if(r[5]) std[r[5].toUpperCase()]=std[r[5].toUpperCase()]||r; if(r[7])k1s[r[7]]=1; if(r[8])k2s[r[8]]=1;});
    var dl=function(id,o){return '<datalist id="'+id+'">'+Object.keys(o).sort().map(function(x){return '<option value="'+esc(x)+'">';}).join('')+'</datalist>';};
    var f=function(id,lab,val,list,ph){return '<div class="field"><label for="'+id+'">'+lab+'</label><input id="'+id+'" value="'+esc(val||'')+'"'+(list?' list="'+list+'"':'')+(ph?' placeholder="'+esc(ph)+'"':'')+' autocomplete="off"></div>';};
    modal(opts.title||'Update Unit',
      (opts.info?'<div class="info">'+opts.info+'</div>':'')+
      '<div class="rec" id="recBox"'+(opts.noRec?' style="display:none"':'')+'><h4>Kode yang mirip</h4><div id="recList" class="empty">Mencari kode yang mirip…</div></div>'+
      '<div class="grid5">'+f('fJ','JENIS UNIT',init.jenis,'dlJ')+f('fO','OWNER',init.owner,'dlO')+f('fT','TYPE/MODEL UNIT',init.type)+f('fA','KODE UNIT SS6 & SAP',init.alias)+f('fS','KODE UNIT STANDAR',init.std,'dlS','kode yang dipakai di Master Unit')+f('fK1','KATEGORI 1',init.kat1,'dlK1')+f('fK2','KATEGORI 2',init.kat2,'dlK2')+'</div>'+'<div class="field"><label for="fA3">STATUS</label><select id="fA3"><option value="1">Aktif</option><option value="0">Tidak Aktif</option></select></div>'+
      '<div class="field"><label for="fN">CATATAN PENYESUAIAN</label><input id="fN" value="'+esc(init.note||'')+'" placeholder="opsional, mis. Nama beda di SAP"></div>'+
      '<div class="hint" id="stdHint"></div>'+dl('dlJ',js)+dl('dlO',os)+dl('dlS',std)+dl('dlK1',k1s)+dl('dlK2',k2s),
      '<button class="btn ghost" data-close>Batal</button><button class="btn" id="fSave">Simpan ke Master Unit</button>');
    var hint=function(){var k=$('#fS').value.trim().toUpperCase(); var r=std[k];
      $('#stdHint').innerHTML=!k?'Isi KODE UNIT STANDAR. Kode yang sudah ada = digabung ke unit itu.':
        (r?'Kode standar <b>'+esc(k)+'</b> sudah ada ('+esc(r[1]||'-')+' · '+esc(r[2]||'-')+'). <b>'+esc($('#fA').value)+'</b> digabung ke unit ini.':'Kode standar baru = unit baru di Master Unit.');};
    $('#fS').addEventListener('input',function(){var r=std[this.value.trim().toUpperCase()]; if(r){ if(!$('#fJ').value) $('#fJ').value=r[1]; if(!$('#fO').value) $('#fO').value=r[2]; if(!$('#fT').value) $('#fT').value=r[3]; if(!$('#fK1').value) $('#fK1').value=r[7]||''; if(!$('#fK2').value) $('#fK2').value=r[8]||''; $('#fA3').value=(r[9]===false?'0':'1'); } hint();});
    $('#fA').addEventListener('input',hint); hint(); $('#fA3').value=(init.aktif===false)?'0':'1';
    if(!opts.noRec) run('apiRecommend',S.token,init.alias).then(function(rec){
      $('#recList').innerHTML=!rec.length?'<div class="empty">Tidak ada kode yang mirip. Isi manual sebagai unit baru.</div>':
        '<table><thead><tr><th>KODE UNIT SS6 & SAP</th><th>KODE UNIT STANDAR</th><th>JENIS</th><th>OWNER</th><th>TYPE</th><th></th></tr></thead><tbody>'+rec.map(function(r,i){
          return '<tr><td class="mono">'+esc(r.alias)+'</td><td class="mono"><b>'+esc(r.std)+'</b></td><td>'+esc(r.jenis)+'</td><td>'+esc(r.owner)+'</td><td>'+esc(r.type)+'</td><td class="c"><button class="btn acc sm" data-r="'+i+'">Pakai</button></td></tr>';}).join('')+'</tbody></table>';
      $('#recList').classList.remove('empty');
      $('#recList').querySelectorAll('[data-r]').forEach(function(b){b.onclick=function(){var r=rec[Number(b.dataset.r)];
        $('#fJ').value=r.jenis||''; $('#fO').value=r.owner||''; $('#fT').value=r.type||''; $('#fS').value=r.std; if(!$('#fN').value) $('#fN').value='Nama beda, disamakan ke '+r.std; hint(); toast('Rekomendasi dipakai: '+r.std);};});
    }).catch(function(e){$('#recList').innerHTML='<div class="err">'+esc(e.message)+'</div>';});
    $('#fSave').onclick=function(){
      var d={jenis:$('#fJ').value,owner:$('#fO').value,type:$('#fT').value,alias:$('#fA').value,std:$('#fS').value,note:$('#fN').value,kat1:$('#fK1').value,kat2:$('#fK2').value,aktif:$('#fA3').value==='1',row:init.row||null};
      if(!d.alias.trim()||!d.std.trim()){toast('KODE UNIT SS6 & SAP dan KODE UNIT STANDAR wajib diisi');return;}
      this.disabled=true;
      run('apiSaveUnit',S.token,d).then(function(r){
        closeModal(); S.master=null; S.dirty++; showDirty();
        if(opts.onSaved) opts.onSaved(d,r);
        toast((r.isNew?'Ditambahkan':'Diupdate')+' di UNIT STANDAR baris '+r.row);
      }).catch(function(e){toast('⚠ '+e.message,5000);}).finally(function(){var b=$('#fSave'); if(b) b.disabled=false;});
    };
  }).catch(fail);
}
function showDirty(){var b=$('#dirtyBar'); b.classList.toggle('hidden',!S.dirty); $('#dirtyTxt').textContent=S.dirty+' perubahan Master Unit tersimpan. Klik Hitung Ulang untuk update dashboard.';}
$('#rebuildBtn').onclick=function(){
  loading(true,'Menghitung ulang tabel bantu & rekap…');
  run('apiRebuild',S.token).then(function(r){S.dirty=0;S.saved={};showDirty();toast('Selesai. Kode belum di list periode ini: '+r.belumKode);return loadMonth(S.data.month);}).catch(fail);
};

/* ================== MASTER UNIT ================== */
function loadMaster(){ if(S.master) return Promise.resolve(S.master); return run('apiMaster',S.token).then(function(m){S.master=m;return m;}); }
function pgMaster(){
  var adm=S.user.role==='ADMIN', up=adm||S.user.role==='SCM'||S.user.role==='GL';
  var std={}, on={}; (S.master||[]).forEach(function(r){ var k=String(r[5]||'').trim().toUpperCase(); if(!k) return; std[k]=1; if(r[9]!==false) on[k]=1; });
  var nB=S.B?S.B.filter(function(g){ return !S.saved[g.src+'|'+g.asli]; }).length:null;
  return pageH('Master unit','',(up?'<button class="btn ghost" id="mUp">⬇ Upload Massal</button>':'')+(adm?'<button class="btn" id="mAdd">+ Tambah Unit</button>':''))+
   '<div class="kpis k2">'+kpiU('Unit aktif',n0(Object.keys(on).length),'unit','dari '+n0(Object.keys(std).length)+' kode standar · '+n0((S.master||[]).length)+' baris alias')+
     (nB==null?'':kpiU('Belum terdaftar',String(nB),'kode',nB?'kode SS6 / SAP bulan ini '+(modeOk('belum')?'<button type="button" class="att-go" data-att-go="belum">Buka Unit Bermasalah ›</button>':''):'semua kode bulan ini sudah ada',nB?'warn':'ok'))+'</div>'+
   '<div class="card tc'+tcCls('mu')+'"><h3><span>Daftar alias unit</span><span class="tools"><input id="mQ" class="q" placeholder="Cari kode / jenis / owner…" size="24">'+tcBtn('mu')+'</span></h3><div class="tbl-wrap" id="mTbl"></div></div>';
}
function renderMaster(){
  var q=($('#mQ').value||'').trim().toUpperCase(), adm=S.user.role==='ADMIN';
  var rows=S.master.filter(function(r){var hay=(r.slice(1).join(' ')+' '+(r[9]===false?'Tidak Aktif':'Aktif')).toUpperCase(); return !q||hay.indexOf(q)>=0;});
  $('#mTbl').innerHTML='<table><thead><tr><th>Baris</th><th>JENIS UNIT</th><th>OWNER</th><th>TYPE/MODEL UNIT</th><th>KODE UNIT SS6 & SAP</th><th>KODE UNIT STANDAR</th><th>KATEGORI 1</th><th>KATEGORI 2</th><th>AKTIF</th><th>CATATAN</th>'+(adm?'<th></th>':'')+'</tr></thead><tbody>'+
   rows.slice(0,600).map(function(r){return '<tr><td class="c num">'+r[0]+'</td><td>'+esc(r[1])+'</td><td>'+esc(r[2])+'</td><td>'+esc(r[3])+'</td><td class="mono">'+esc(r[4])+'</td><td class="mono"><b>'+esc(r[5])+'</b></td><td>'+esc(r[7]||'')+'</td><td>'+esc(r[8]||'')+'</td><td class="c">'+(r[9]===false?chip('Tidak Aktif','bad'):chip('Aktif','ok'))+'</td><td>'+esc(r[6])+'</td>'+(adm?'<td class="c"><button class="btn ghost sm" data-m="'+r[0]+'">Edit</button></td>':'')+'</tr>';}).join('')+
   '</tbody></table>'+(rows.length>600?'<div class="note">Menampilkan 600 dari '+rows.length+' baris. Persempit pencarian.</div>':'');
  tcOpt($('#mTbl table'),[0,7,9]);
  $('#mTbl').querySelectorAll('[data-m]').forEach(function(b){b.onclick=function(){var r=S.master.filter(function(x){return x[0]===Number(b.dataset.m);})[0];
    unitForm({row:r[0],jenis:r[1],owner:r[2],type:r[3],alias:r[4],std:r[5],note:r[6],kat1:r[7],kat2:r[8],aktif:r[9]},{title:'Edit Unit · baris '+r[0],noRec:true,onSaved:function(){if(S.page==='master') render();}});};});
}
function bindMaster(){ $('#mQ').oninput=renderMaster; renderMaster();
  var u=$('#mUp'); if(u) u.onclick=function(){ goPage('upload'); setTimeout(function(){ var c=$('#fdropMST'); if(c) c.scrollIntoView({behavior:'smooth',block:'center'}); },100); };
  var a=$('#mAdd'); if(a) a.onclick=function(){unitForm({},{title:'Tambah Unit',noRec:true,onSaved:function(){if(S.page==='master') render();}});}; }

/* ================== UPLOAD ================== */
var UP={};
function pgUpload(){
  var cloud='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 13v8"/><path d="M8 17l4-4 4 4"/><path d="M20 16.6A5 5 0 0 0 18 7h-1.3A8 8 0 1 0 4 15.3"/></svg>';
  var ics={SS6:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 22V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v17"/><path d="M2 22h13"/><path d="M14 10h2a2 2 0 0 1 2 2v4a2 2 0 0 0 4 0V8l-3-3"/><rect x="6" y="6" width="5" height="4"/></svg>',SAP:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/></svg>'};
  var card=function(t){return '<div class="up-card up2"><div class="up-h"><div class="up-ic">'+ics[t]+'</div><div><h3>'+(t==='SAP'?'PENGELUARAN SAP':'PENGELUARAN SS6')+'</h3></div><button class="btn ghost sm" id="tpl'+t+'">⬇ Template</button></div>'+
    '<label class="drop" id="drop'+t+'" for="file'+t+'">'+cloud+'<b>Klik atau tarik file ke sini</b><span>.xlsx · .xls · .csv</span></label><input type="file" id="file'+t+'" accept=".xlsx,.xls,.csv" class="hidden">'+
    '<div id="info'+t+'" class="hint"></div><div class="progress"><div id="prog'+t+'"></div></div>'+
    '<button class="btn u-w100" id="go'+t+'" disabled>Upload &amp; Ganti Data '+t+'</button></div>';};
  var fcard=function(d){return '<div class="up-card up2 up3"><div class="up-h"><div class="up-ic">'+UPIC[d.id]+'</div><div><h3>'+d.t+'</h3></div><button class="btn ghost sm" id="ftpl'+d.id+'">⬇ Template</button></div>'+
    '<label class="drop" id="fdrop'+d.id+'" for="ffile'+d.id+'">'+cloud+'<b>Klik atau tarik file</b></label><input type="file" id="ffile'+d.id+'" accept=".xlsx,.xls,.csv" class="hidden">'+
    '<div id="finfo'+d.id+'" class="hint"></div><div class="progress"><div id="fprog'+d.id+'"></div></div>'+
    '<button class="btn u-w100" id="fgo'+d.id+'" disabled>Upload '+d.t+'</button></div>';};
  return pageH('Upload data','File Excel / CSV sesuai template.','')+
   '<div class="sec-l">SS6 &amp; SAP <small>data lama pada periode yang sama diganti</small></div>'+
   '<div class="up-grid">'+card('SS6')+card('SAP')+'</div>'+
   '<div class="sec-l">Data fuel <small>baris yang sama di-update, bukan dobel</small></div>'+
   '<div class="up-grid up-grid3">'+UPF.map(fcard).join('')+'</div>'+
   '<div class="up-card up2"><div class="up-h"><div><h3>Spreadsheet APK</h3></div></div><button class="btn ghost u-w100" id="sheetApkDl">⬇ Download Spreadsheet APK</button></div>'+
   '<details class="up-card up-per"><summary>Pengaturan periode presisi</summary><div class="tools u-mt12"><input type="month" id="perIn" value="'+esc(S.data.periode||'')+'"><button class="btn ghost" id="perSave">Simpan &amp; Hitung Ulang</button></div></details>';
}
/* ================== UPLOAD DATA FUEL (1 pintu) ================== */
function upCode(v){ var s=String(v==null?'':v).trim().toUpperCase().replace(/\.0$/,''); if(/^FT[\s\-]*\w/.test(s)&&!/^FS/.test(s)) s=s.replace(/^FT[\s\-]*/,''); return s; }
function poSupplierCode(supplier,textSolar){ var x=(String(supplier||'')+' '+String(textSolar||'')).toUpperCase();
  if(/PERTAMINA|PATRA NIAGA|1000000104|\(PPN\)|(^|\s)PPN(\s|$)/.test(x)) return 'PPN';
  if(/SINARALAM|DUTAPERDANA|1000000366|\(SADP\)|(^|\s)SADP(\s|$)/.test(x)) return 'SADP';
  if(/PETRO PERKASA|1000000191|\(PPI\)|(^|\s)PPI(\s|$)/.test(x)) return 'PPI';
  if(/\(BIB\)|(^|\s)BIB(\s|$)/.test(x)) return 'BIB';
  return ''; }
/* No BA auto: nomor saja (33587) dilengkapi 33587/PPN/XII/2026 dari vendor + tanggal penerimaan;
   nomor lengkap berformat lama (ada '/') tidak diubah. */
function baNoAuto(no,vendor,tanggal){ var n=String(no==null?'':no).trim();
  if(!/^\d+$/.test(n)) return n;
  var v=poSupplierCode(vendor,'')||(['PPN','SADP','PPI'].indexOf(String(vendor||'').trim().toUpperCase())>=0?String(vendor).trim().toUpperCase():'');
  var t=String(tanggal||'').slice(0,10);
  if(!v||!/^\d{4}-\d{2}-\d{2}$/.test(t)) return n;
  return n+'/'+v+'/'+['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'][Number(t.slice(5,7))-1]+'/'+t.slice(0,4); }
function upPick(r,keys){ var o={}; keys.forEach(function(k){ if(r[k]!==undefined&&r[k]!=='') o[k]=r[k]; }); return o; }
function upIsNum(v){ if(v===''||v==null) return false; if(typeof v==='number') return isFinite(v); var n=Number(String(v).trim().replace(/\./g,'').replace(',','.')); return isFinite(n); }
var UPIC={PEN:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 7h13v10H1z"/><path d="M14 10h4l3 3v4h-7"/><circle cx="5.5" cy="18" r="1.8"/><circle cx="17.5" cy="18" r="1.8"/></svg>',TRF:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7h13l-4-4"/><path d="M17 17H4l4 4"/></svg>',AWL:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8v13H3V8"/><path d="M1 3h22v5H1z"/><path d="M10 12h4"/></svg>',FM:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 14l4-4"/><path d="M3.3 19a10 10 0 1 1 17.4 0"/><circle cx="12" cy="14" r="1.5"/></svg>',SND:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.7l5.6 7.6a7 7 0 1 1-11.2 0z"/><path d="M9 14h6"/></svg>',UNT:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 7h13v10H1z"/><path d="M14 10h4l3 3v4h-7"/><circle cx="5.5" cy="18" r="1.8"/><circle cx="17.5" cy="18" r="1.8"/></svg>',HM:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 14l4-4"/><path d="M3.3 19a10 10 0 1 1 17.4 0"/><circle cx="12" cy="14" r="1.5"/></svg>',MPO:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M9 13h6M9 17h6"/></svg>',TRS:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7h13l-4-4"/><path d="M17 17H4l4 4"/></svg>',GRS:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>',SLH:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-5.5-7-11a7 7 0 0 1 14 0c0 5.5-7 11-7 11z"/><circle cx="12" cy="10" r="2.6"/></svg>',MST:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/></svg>'};
var UPF=[
 {id:'PEN',ic:'IN',t:'PENERIMAAN',d:'Ke sheet UNLOADING, per DO',table:'PENERIMAAN',cols:['TANGGAL','SHIFT','TRANSPORTIR','NAMA_DRIVER','NO_LAMBUNG','NO_POLISI','NO_DOKUMEN','NO_PO','KAPASITAS','TERA_SITE_DEPAN','TERA_SITE_BELAKANG','VISUAL','DENSITY','TEMP','JALUR','TANDON','JAM_START','JAM_STOP','FLOWMETER_AWAL','FLOWMETER_AKHIR','KETERANGAN','APPROVAL_GL','CATATAN_APPROVAL'],
  note:['Wajib: TANGGAL, SHIFT, NO_POLISI, TANDON','NO_POLISI harus sudah ada di DATA UNIT','NO_DOKUMEN sama = di-update','Kolom rumus (T2, kepekaan, selisih, volume tera, deviasi) tidak perlu diisi','JAM_START / JAM_STOP format 07:30'],
  build:function(R){ var M={NAMA_DRIVER:'DRIVER',NO_POLISI:'NOPOL',TERA_SITE_DEPAN:'TERA_DEPAN',TERA_SITE_BELAKANG:'TERA_BELAKANG',TANDON:'STORAGE',FLOWMETER_AWAL:'START_FLOW',FLOWMETER_AKHIR:'END_FLOW',FLOMETER_AKHIR:'END_FLOW',QTY_DO:'KAPASITAS'};
    return [{t:'PENERIMAAN',rows:R.map(function(r){ var o={}; Object.keys(r).forEach(function(k){ if(r[k]!==''&&r[k]!=null) o[M[k]||k]=r[k]; }); if(o.STORAGE) o.STORAGE=upCode(o.STORAGE); if(!o.VISUAL) o.VISUAL='BERSIH'; if(o.JALUR) o.JALUR=jalurN(o.JALUR); return o; })}]; }},
 {id:'GRS',ic:'GR',t:'PENERIMAAN SAP',d:'GR SAP',cols:['No Material Document','Tanggal','No PO','Qty','Amount in LC'],
  note:['File penerimaan SAP apa adanya, tanpa header','Atau isi template ini: No Material Document, Tanggal, No PO, Qty, Amount in LC','Baris cancel qty negatif ikut terbaca'],
  build:function(R){ return [{t:'GRSAP',rows:R}]; }},
 {id:'TRS',ic:'TS',t:'TRANSFER SAP',d:'Transfer SAP',cols:['No Material Document','Tanggal','Dari','Ke','Qty'],
  note:['File transfer stock SAP apa adanya, tanpa header','Atau isi template ini: No Material Document, Tanggal, Dari, Ke, Qty','Baris cancel movement 312 ikut terbaca'],
  build:function(R){ return [{t:'TRFSAP',rows:R}]; }},
 {id:'TRF',ic:'TF',t:'TRANSFER STOCK',d:'FS → FT, FT → FT, FT → FS',table:'TRANSFER',cols:['TANGGAL','SHIFT','PENGISIAN','DARI','KE','START_FLOW','END_FLOW','JALUR','SND_AWAL','QTY_AWAL','SND_AKHIR','QTY_AKHIR','KETERANGAN'],
  note:['Wajib: TANGGAL, SHIFT, PENGISIAN, DARI, KE, START_FLOW','DARI / KE: FS11–FS15, FS10, atau nomor FT (2505)','SND_AWAL / SND_AKHIR = sounding FT tujuan (cm), QTY kosong = otomatis dari tera','Tanggal + KE (FT) + total qty (END_FLOW-START_FLOW) + START_FLOW + END_FLOW sama = replace data lama'],
  build:function(R){ return [{t:'TRANSFER',rows:R.map(function(r){ var o=Object.assign({},r); o.DARI=upCode(o.DARI); o.KE=upCode(o.KE); if(o.JALUR!=null&&o.JALUR!=='') o.JALUR=jalurN(o.JALUR); return o; })}]; }},
 {id:'AWL',ic:'AW',t:'STOCK AWAL',d:'Tiap tgl 1 / stock opname. Tidak diupload = lanjut stock akhir',table:'STOCK_AWAL',cols:['TANGGAL','STORAGE','SOUNDING','QTY','KETERANGAN'],
  note:['Wajib: TANGGAL, STORAGE, QTY','STORAGE: FS11–FS15, FS10, nomor FT','Storage + tanggal sama = di-update'],
  build:function(R){ return [{t:'STOCK_AWAL',rows:R.map(function(r){ var o=Object.assign({},r); o.STORAGE=upCode(o.STORAGE||o.FT); delete o.FT; return o; })}]; }},
 {id:'FM',ic:'FM',t:'FLOWMETER',d:'Flow awal & akhir FT per shift (pengisian 1 & 2) + lokasi',cols:['TANGGAL','SHIFT','FT','LOKASI','FLOW_AWAL_1','FLOW_AKHIR_1','FLOW_AWAL_2','FLOW_AKHIR_2','GROUNDTEST_1','GROUNDTEST_2'],
  note:['Wajib: TANGGAL, SHIFT, FT','1 baris = 1 FT 1 shift. _1 = pengisian pertama, _2 = pengisian kedua','Sel kosong = data di web tidak diubah','LOKASI boleh kosong'],
  build:function(R){ var ft=[],lok=[];
    R.forEach(function(r){ var base={TANGGAL:r.TANGGAL,SHIFT:r.SHIFT,FT:upCode(r.FT||r.STORAGE)};
      if(r.PENGISIAN!==undefined&&r.PENGISIAN!==''){ var o=Object.assign({PENGISIAN:r.PENGISIAN},base,upPick(r,['FLOW_AWAL','FLOW_AKHIR','GROUNDTEST'])); if(Object.keys(o).length>4) ft.push(o); }
      [1,2].forEach(function(p){ var x={}; ['FLOW_AWAL','FLOW_AKHIR','GROUNDTEST'].forEach(function(k){ var v=r[k+'_'+p]; if(v!==undefined&&v!=='') x[k]=v; });
        if(Object.keys(x).length) ft.push(Object.assign({PENGISIAN:p},base,x)); });
      if(r.LOKASI!==undefined&&r.LOKASI!=='') lok.push(Object.assign({},base,{LOKASI:r.LOKASI})); });
    return [{t:'FT',rows:ft},{t:'LOKASI',rows:lok}]; }},
 {id:'SND',ic:'SD',t:'SOUNDING & STOCK AKHIR',d:'Aktual akhir shift: maintank FS11–FS15 dan FT',cols:['TANGGAL','SHIFT','TANKI','SOUNDING','TEMP','QTY','KETERANGAN'],
  note:['Wajib: TANGGAL, SHIFT, TANKI, dan SOUNDING (cm) atau QTY','QTY kosong = otomatis dihitung dari tabel tera','TEMP (°C) hanya untuk maintank, boleh kosong','TANKI: FS11–FS15, FS10, atau nomor FT','Sel kosong = data di web tidak diubah'],
  build:function(R){ var mt=F.init.maintank||[], snd=[], ft=[];
    R.forEach(function(r){ var c=upCode(r.STORAGE||r.FT), base={TANGGAL:r.TANGGAL,SHIFT:r.SHIFT};
      var q=r.QTY!==undefined&&r.QTY!==''?r.QTY:r.SOUNDING_QTY;
      if(mt.indexOf(c)>=0){ var o=Object.assign({STORAGE:c},base,upPick(r,['SOUNDING','TEMP','KETERANGAN'])); if(q!==undefined&&q!=='') o.QTY=q; snd.push(o); }
      else { var x=Object.assign({FT:c,PENGISIAN:2},base,upPick(r,['SOUNDING'])); if(q!==undefined&&q!=='') x.SOUNDING_QTY=q; ft.push(x); } });
    return [{t:'SOUNDING',rows:snd},{t:'FT',rows:ft}]; }},
 {id:'UNT',ic:'UN',t:'DATA UNIT',d:'FT \u2194 No Polisi (mapping truk)',table:'DATA UNIT',cols:['NO_LAMBUNG','UNIT','NO_POLISI','T2_DEPAN','T2_BELAKANG','KEPEKAAN_DEPAN','KEPEKAAN_BELAKANG','TGL_KALIBRASI','MASA_VALID'],
  note:['Wajib: NO_LAMBUNG, NO_POLISI, T2_DEPAN, T2_BELAKANG, KEPEKAAN_DEPAN, KEPEKAAN_BELAKANG','NO_POLISI sama = di-update (bukan dobel)','T2 dan kepekaan wajib diisi dari surat tera','TGL_KALIBRASI / MASA_VALID format yyyy-mm-dd, boleh kosong','NO_LAMBUNG contoh FT-1012'],
  build:function(R){ var M={NO_POLISI:'NOPOL',KEPEKAAN_DEPAN:'KEP_DEPAN',KEPEKAAN_BELAKANG:'KEP_BELAKANG',FT:'UNIT'};
    return [{t:'DATA UNIT',rows:R.map(function(r){ var o={}; Object.keys(r).forEach(function(k){ if(r[k]!==''&&r[k]!=null) o[M[k]||k]=r[k]; });
      if(o.TGL_KALIBRASI) o.TGL_KALIBRASI=fuDateKey(o.TGL_KALIBRASI);
      if(o.MASA_VALID) o.MASA_VALID=fuDateKey(o.MASA_VALID);
      return o; }).filter(function(o){ return o.NO_LAMBUNG&&o.NOPOL; })}]; },
  validate:function(R){ var i,r,n,miss,bad,dk;
    for(i=0;i<R.length;i++){ r=R[i]; n=i+2;
      if(!r.NO_LAMBUNG||!r.NO_POLISI) return 'Baris '+n+': NO_LAMBUNG dan NO_POLISI wajib diisi';
      miss=['T2_DEPAN','T2_BELAKANG','KEPEKAAN_DEPAN','KEPEKAAN_BELAKANG'].filter(function(k){ return r[k]===''||r[k]==null; });
      if(miss.length) return 'Baris '+n+': '+miss.join(', ')+' wajib diisi (dari surat tera)';
      bad=['T2_DEPAN','T2_BELAKANG','KEPEKAAN_DEPAN','KEPEKAAN_BELAKANG'].filter(function(k){ return !upIsNum(r[k]); });
      if(bad.length) return 'Baris '+n+': '+bad.join(', ')+' bukan angka';
      dk=['TGL_KALIBRASI','MASA_VALID'].filter(function(k){ return r[k]!==''&&r[k]!=null&&!/^\d{4}-\d{2}-\d{2}$/.test(fuDateKey(r[k])); });
      if(dk.length) return 'Baris '+n+': '+dk.join(', ')+' tanggal tidak valid (yyyy-mm-dd)';
    }
    return ''; },
  save:function(rows,prog){ var saved=0, errors=[];
    var next=function(i){ if(i>=rows.length) return Promise.resolve({saved:saved,errors:errors});
      return run('apiUnitSave',S.token,rows[i]).then(function(){ saved++; prog(saved); return next(i+1); })
        .catch(function(e){ errors.push('Baris '+(i+2)+': '+(e.message||e)); prog(i+1); return next(i+1); }); };
    return next(0); }},
 {id:'HM',ic:'HM',t:'HOUR METER',d:'HM awal + HM akhir per segmen kerja (shift + operator)',cols:['UNIT','TANGGAL','SHIFT','NRP','NAMA KARYAWAN','DEPT','HM START','HM STOP','ACTIVITY'],
  note:['Wajib: UNIT, TANGGAL, SHIFT, HM START','HM STOP boleh kosong (segmen masih berjalan)','UNIT + TANGGAL + SHIFT + NRP + HM START sama = di-update, terakhir menang (bukan dobel)','HM STOP < HM START dilewati','HM 2 angka di belakang koma','TANGGAL format dd-mm-yyyy (05-12-2026), yyyy-mm-dd, atau tanggal Excel biasa','Unit belum terdaftar tetap disimpan, tampil di UNIT PROBLEM'],
  skipBadRows:true,   // bad rows are dropped in build() with a per-row reason; they must not disable the Upload button
  build:function(R){ var valid=[], skipped=[];
    // Header file asli 'HM Start'/'HM Stop' dinormalisasi jadi HM_START/HM_STOP oleh fuNormKey;
    // header UNIT dinormalisasi jadi FT oleh fuNormKey (FU_ALIAS); kirim ke server sebagai UNIT.
    // Urutan Start vs Stop TIDAK dicek di sini (format desimal Indonesia rawan salah baca) — server yang menolaknya per baris.
    var badNum=function(v){ if(v===''||v==null) return true; if(typeof v==='number') return !isFinite(v)||v<0;
      var s=String(v).trim(); return !/^[()\-+0-9.,\s]+$/.test(s)||/^\(.*\)$/.test(s)||s.charAt(0)==='-'; };
    R.forEach(function(r,i){ var n=i+2, unit=String(r.FT||r.UNIT||'').trim();
      if(!unit){ skipped.push({baris:n,unit:'',alasan:'UNIT wajib diisi'}); return; }
      if(!fuRealDate(r.TANGGAL)){ skipped.push({baris:n,unit:unit,alasan:'TANGGAL tidak valid (dd-mm-yyyy atau yyyy-mm-dd)'}); return; }
      var a=r.HM_START!==undefined?r.HM_START:(r.HM_AWAL!==undefined?r.HM_AWAL:r.HM);
      var b=r.HM_STOP!==undefined?r.HM_STOP:(r.HM_AKHIR!==undefined?r.HM_AKHIR:'');
      if(badNum(a)){ skipped.push({baris:n,unit:unit,alasan:'HM Start wajib angka ≥ 0'}); return; }
      if(b!==''&&b!=null&&badNum(b)){ skipped.push({baris:n,unit:unit,alasan:'HM Stop wajib angka ≥ 0'}); return; }
      valid.push({UNIT:unit, TANGGAL:r.TANGGAL, SHIFT:r.SHIFT, NRP:r.NRP, NAMA_KARYAWAN:r.NAMA_KARYAWAN, DEPT:r.DEPT, HM_START:a, HM_STOP:b, ACTIVITY:r.ACTIVITY}); });
    var out=[{t:'HM',rows:valid}]; out.skipped=skipped; return out; },
  save:function(rows,prog){ return run('apiHmUpload',S.token,rows).then(function(res){ prog(rows.length);
    var errors=(res.errors||[]).map(function(e){ return 'Baris '+e.baris+': '+(e.unit?e.unit+' — ':'')+e.alasan; });
    var warnings=(res.peringatan||[]).map(function(w){ return 'Baris '+w.baris+': '+(w.unit?w.unit+' — ':'')+w.alasan; });
    return {saved:(res.baru||0)+(res.diperbarui||0), errors:errors, warnings:warnings}; }); }},
 {id:'MPO',ic:'PO',t:'MASTER PO',d:'PO \u2192 supplier + Text Solar (B50/B0)',table:'PO',cols:['No. PO','Supplier','Text Solar'],
  note:['Wajib: No. PO, Supplier','Supplier boleh nama lengkap dari SAP, contoh: 1000000104 PERTAMINA PATRA NIAGA','Supplier dibaca jadi kode: PERTAMINA PATRA NIAGA = PPN, SINARALAM DUTAPERDANA II = SADP, PETRO PERKASA INDONESIA = PPI','Text Solar contoh: SOLAR B50 (PPN) atau SOLAR B0 (PPN)','No. PO yang sudah ada di-update, bukan dobel','Text Solar kosong = Text Solar lama dipertahankan'],
  build:function(R){ return [{t:'PO',rows:R.map(function(r){ var o={NO_PO:String(r.NO_PO==null?'':r.NO_PO).trim().replace(/\.0$/,''),SUPPLIER:poSupplierCode(r.SUPPLIER,r.TEXT_SOLAR)};
      var ts=String(r.TEXT_SOLAR==null?'':r.TEXT_SOLAR).trim(); if(ts) o.KETERANGAN=ts;
      if(r.TANGGAL_PO) o.TANGGAL_PO=r.TANGGAL_PO; if(r.MATERIAL) o.MATERIAL=r.MATERIAL;
      if(r.QTY_PO!==''&&r.QTY_PO!=null) o.QTY_PO=r.QTY_PO; if(r.SISA_PO!==''&&r.SISA_PO!=null) o.SISA_PO=r.SISA_PO;
      o.DELETION=String(r.DELETION||'').trim().toUpperCase(); return o; })}]; },
  validate:function(R){ for(var i=0;i<R.length;i++){ var r=R[i], n=i+2;
      if(!String(r.NO_PO==null?'':r.NO_PO).trim()) return 'Baris '+n+': No. PO wajib diisi';
      if(String(r.DELETION||'').trim().toUpperCase()==='L') continue;
      if(!poSupplierCode(r.SUPPLIER,r.TEXT_SOLAR)) return 'Baris '+n+': Supplier tidak dikenal (PPN / SADP / PPI)';
    } return ''; }},
 {id:'SLH',ic:'LH',t:'UPLOAD SLA HD',d:'Template 2 sheet RFU / BD buat SLA Pengisian HD',cols:['NO','LIST UNIT'],
  note:['Sheet RFU: 6 lokasi kuning (WORKSHOP HD, WORKSHOP FMC, PITSTOP SELATAN, PITSTOP TENGAH, PITSTOP UTARA, RANGKONG), nomor 1-50, tinggal copas LIST UNIT','Sheet BD: NO, LIST UNIT, LOKASI UNIT. Unit BD tidak dihitung SLA','Tanggal + shift dipilih saat preview sebelum simpan','UNIT: HD / H5 / SRT, contoh HD78228, H57024AMM, SRT123','Upload daftar lengkap tiap awal shift; tanggal + shift yang sama diganti daftar baru','Unit terisi terbaca otomatis dari input teman-teman / SS6'],
  skipBadRows:true,
  build:function(R){ var valid=[], skipped=[], lastBySheet={}, seen={}, dup=[], konflik=[], perLokasi={}, bdN=0;
    var normU=function(u){ return String(u||'').toUpperCase().replace(/[\s\-_./]/g,''); };
    R.forEach(function(r,i){ var n=i+2, unit=String(r.FT||r.UNIT||r.NO_UNIT||r.UNIT_HD||r.KODE_UNIT||'').trim(),
        status=String(r.STATUS||'').trim().toUpperCase(), cluster=String(r.CLUSTER||r.CLUSTER_SHEET||'').trim(),
        lokasi=String(r.LOKASI||cluster||'').trim();
      if(status==='RFU'||status==='BD'){
        if(!unit) return;
        if(!/^(HD|H5|SRT)[0-9]/.test(normU(unit))){ skipped.push({baris:n,unit:unit,alasan:'UNIT tidak dikenal (harus HD/H5/SRT)'}); return; }
        var k=normU(unit);
        if(seen[k]&&seen[k]!==status){ konflik.push(unit); }
        else if(seen[k]===status){ dup.push(unit); return; }
        seen[k]=status;
        if(status==='BD'){ bdN++; valid.push({status:'BD',lokasi:lokasi,cluster:lokasi,unit:unit}); }
        else { perLokasi[cluster]=(perLokasi[cluster]||0)+1; valid.push({status:'RFU',cluster:cluster,lokasi:cluster,unit:unit}); }
        return;
      }
      var sheetKey=String(r.CLUSTER_SHEET||cluster), last=lastBySheet[sheetKey]||{};
      var tanggal=fuRealDate(r.TANGGAL)?r.TANGGAL:(r.TANGGAL?'':last.tanggal);
      var shiftTxt=String(r.SHIFT==null?'':r.SHIFT).trim(), shiftM=shiftTxt.match(/^(?:shift\s*)?([12])$/i);
      var shift=shiftM?Number(shiftM[1]):(shiftTxt?'':last.shift);
      if(!fuRealDate(tanggal)){ skipped.push({baris:n,unit:unit,alasan:'TANGGAL tidak valid (yyyy-mm-dd)'}); return; }
      if([1,2].indexOf(shift)<0){ skipped.push({baris:n,unit:unit,alasan:'SHIFT harus 1 / 2'}); return; }
      if(!cluster){ skipped.push({baris:n,unit:unit,alasan:'CLUSTER wajib diisi'}); return; }
      if(!unit){ skipped.push({baris:n,unit:'',alasan:'UNIT wajib diisi'}); return; }
      lastBySheet[sheetKey]={tanggal:tanggal,shift:shift};
      valid.push({tanggal:tanggal,shift:shift,cluster:cluster,unit:unit}); });
    var out=[{t:'LOKASI_HD',rows:valid}]; out.skipped=skipped;
    out.preview={perLokasi:perLokasi,bd:bdN,duplikat:dup,konflik:konflik,
      baru:valid.some(function(x){return x.status;})};
    return out; },
  save:function(rows,prog){ var baru=rows.some(function(x){return x.status;});
    var body={rows:rows};
    if(baru){ var t=document.getElementById('slhTgl'), sh=document.getElementById('slhShift');
      body.tanggal=t?t.value:''; body.shift=sh?Number(sh.value):1;
      if(!/^\d{4}-\d{2}-\d{2}$/.test(body.tanggal)) return Promise.reject(new Error('Pilih tanggal snapshot dulu di preview')); }
    return slahdApi('/api/sla-hd/lokasi',{method:'POST',body:body}).then(function(res){ prog(rows.length);
    return {saved:res.saved||0, errors:(res.errors||[]).map(function(e){ return 'Baris '+e.baris+': '+(e.unit?e.unit+' — ':'')+e.alasan; })}; }); }},
 // Kartu MASTER UNIT: tidak ikut bindFuelUpload (baca file + dry-run 2 langkah, lihat bindMasterUpload).
 // Template 9 kolom; file lama (header baris 3) tetap bisa dipakai — header dicari di 20 baris pertama.
 {id:'MST',ic:'MU',t:'MASTER UNIT',d:'Unit + alias: tambah / ubah massal (KATEGORI, AKTIF)',cols:['KODE UNIT SS6 & SAP','KODE UNIT STANDAR','JENIS UNIT','OWNER','TYPE/MODEL UNIT','KATEGORI 1','KATEGORI 2','AKTIF','CATATAN'],
  note:['Wajib: KODE UNIT SS6 & SAP, KODE UNIT STANDAR','Satu baris file = satu baris alias; standar sama = satu unit','Sel kosong = nilai lama dipertahankan (tidak dihapus)','AKTIF: Aktif / Tidak Aktif, Ya / Tidak, 1 / 0 (kosong = unit baru Aktif, unit lama dipertahankan)','File lama (header baris 3) tetap bisa dipakai — header dicari di 20 baris pertama','Alias yang sudah menunjuk unit lain akan PINDAH ke unit di file','Ejaan standar yang beda spasi/strip digabung ke unit yang sudah ada']}
];
function upTemplate(d){
  if(d.id==='SLH'){ var wb2=XLSX.utils.book_new();
    var lokasi6=['WORKSHOP HD','WORKSHOP FMC','PITSTOP SELATAN','PITSTOP TENGAH','PITSTOP UTARA','RANGKONG'];
    var rfu=[[],[]];
    lokasi6.forEach(function(nama){ rfu[0].push('LOKASI UNIT',nama); rfu[1].push('NO','LIST UNIT'); });
    for(var i=1;i<=50;i++){ var row=[]; lokasi6.forEach(function(){ row.push(i,''); }); rfu.push(row); }
    var wR=XLSX.utils.aoa_to_sheet(rfu);
    wR['!cols']=[]; lokasi6.forEach(function(){ wR['!cols'].push({wch:7},{wch:18}); });
    lokasi6.forEach(function(nama,j){ var c=wR[XLSX.utils.encode_cell({r:0,c:j*2+1})];
      if(c) c.s={fill:{fgColor:{rgb:'FFFF00'}},font:{bold:true}}; });
    XLSX.utils.book_append_sheet(wb2,wR,'RFU');
    var bd=[['NO','LIST UNIT','LOKASI UNIT']];
    for(var k=1;k<=50;k++) bd.push([k,'','']);
    var wB=XLSX.utils.aoa_to_sheet(bd); wB['!cols']=[{wch:7},{wch:20},{wch:24}];
    XLSX.utils.book_append_sheet(wb2,wB,'BD');
    XLSX.writeFile(wb2,'TEMPLATE_UPLOAD_SLA_HD_RFU_BD.xlsx'); return; }
  var wb=XLSX.utils.book_new(), ws=XLSX.utils.aoa_to_sheet([d.cols]); ws['!cols']=d.cols.map(function(c){return {wch:Math.max(12,c.length+3)};});
  XLSX.utils.book_append_sheet(wb,ws,d.t.replace(/[^A-Z0-9 ]/g,'').slice(0,30));
  var hasTglNote=d.cols.indexOf('TANGGAL')<0||d.note.some(function(x){ return x.indexOf('TANGGAL format')===0; });   // kartu yang sudah tulis format tanggal sendiri (mis. HM: dd-mm-yyyy) tidak perlu baris generik ini
  var info=XLSX.utils.aoa_to_sheet([['TEMPLATE '+d.t],[]].concat(d.note.map(function(x){return ['• '+x];})).concat(hasTglNote?[]:[['• TANGGAL format yyyy-mm-dd atau tanggal Excel biasa']]).concat([['• Nama sheet bebas, yang dibaca sheet pertama']]));
  info['!cols']=[{wch:80}]; XLSX.utils.book_append_sheet(wb,info,'PETUNJUK');
  XLSX.writeFile(wb,'TEMPLATE_'+d.t.replace(/[^A-Z0-9]+/g,'_').replace(/_$/,'')+'.xlsx');
}
/* Fallback header untuk file template sendiri (PENERIMAAN SAP / TRANSFER SAP):
   parser posisi SAP mentah tidak menemukan baris -> baca menurut nama header template.
   TRANSFER SAP template 1 baris Dari->Ke dipecah jadi pasangan asal (-) / tujuan (+). */
function sapTplRows(A,kind){
  var hi=-1, idx={};
  for(var i=0;i<Math.min(A.length,20);i++){ var m={};
    (A[i]||[]).forEach(function(c,j){ var k=fuNormKey(c==null?'':c); if(k&&m[k]==null) m[k]=j; });
    if(m.NO_MATERIAL_DOCUMENT!=null||m.MATERIAL_DOCUMENT!=null){ hi=i; idx=m; break; } }
  if(hi<0) return [];
  var g=function(a,keys){ for(var t=0;t<keys.length;t++) if(idx[keys[t]]!=null) return a[idx[keys[t]]]; return ''; };
  var numV=function(v){ if(typeof v==='number') return v; var x=String(v==null?'':v).trim();
    if(/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(x)) return Number(x.replace(/\./g,'').replace(',','.'));
    return Number(x.replace(',','.')); };
  var out=[], perMd={};
  A.slice(hi+1).forEach(function(a){
    if(!a||!a.some(function(c){return c!==''&&c!=null;})) return;
    var md=String(g(a,['NO_MATERIAL_DOCUMENT','MATERIAL_DOCUMENT','MD'])||'').trim().replace(/\.0$/,'');
    var qty=numV(g(a,['QTY'])); if(!md||!isFinite(qty)) return;
    var tgl=fuDateKey(g(a,['TANGGAL'])), item=String(g(a,['ITEM'])||'').trim();
    var nextItem=function(){ perMd[md]=(perMd[md]||0)+1; return String(perMd[md]); };
    if(kind==='GRS'){
      out.push({md:md,item:item||nextItem(),TANGGAL:tgl,tanggal:tgl,
        no_po:String(g(a,['NO_PO'])||'').trim().replace(/\.0$/,''),
        storage:String(g(a,['STORAGE','TANDON'])||'').trim(),qty:qty,
        amount:numV(g(a,['AMOUNT_IN_LC','AMOUNT']))||'',
        movement:String(g(a,['MOVEMENT'])||'').trim(),material:String(g(a,['MATERIAL'])||'').trim(),
        teks:String(g(a,['TEKS','TEXT'])||'').trim()});
    } else {
      var dari=String(g(a,['DARI'])||'').trim(), ke=String(g(a,['KE'])||'').trim(), st=String(g(a,['STORAGE','TANDON'])||'').trim();
      var base={md:md,TANGGAL:tgl,tanggal:tgl,movement:String(g(a,['MOVEMENT'])||'').trim(),
        material:String(g(a,['MATERIAL'])||'').trim(),fm:String(g(a,['FM'])||'').trim(),
        shift:String(g(a,['SHIFT'])||'').trim(),teks:String(g(a,['TEKS','TEXT'])||'').trim()};
      if(dari&&ke){ out.push(Object.assign({},base,{item:nextItem(),storage:dari,qty:-Math.abs(qty)}));
        out.push(Object.assign({},base,{item:nextItem(),storage:ke,qty:Math.abs(qty)})); }
      else if(st) out.push(Object.assign({},base,{item:item||nextItem(),storage:st,qty:qty}));
    }
  });
  return out;
}
function bindFuelUpload(){
  UPF.forEach(function(d){
    if(d.id==='MST') return;   // kartu MASTER UNIT punya binder sendiri (bindMasterUpload): pratinjau dry-run dulu, baru Simpan
    var jobs=null, info=$('#finfo'+d.id), btn=$('#fgo'+d.id), bar=$('#fprog'+d.id), dz=$('#fdrop'+d.id);
    $('#ftpl'+d.id).onclick=function(){ upTemplate(d); };
    var read=function(file){ btn.disabled=true; bar.style.width='0'; info.textContent='Membaca file…';
      var fr=new FileReader(); fr.onload=function(e){ try{
        var wb=XLSX.read(new Uint8Array(e.target.result),{type:'array'});
        var sn=wb.SheetNames.filter(function(n){return fuNormKey(n)!=='PETUNJUK';})[0]; if(!sn) throw new Error('Sheet data tidak ada');
        var R=null;
        if(d.id==='SLH'){ R=[];
          var sheetRfu=wb.SheetNames.filter(function(n){return fuNormKey(n)==='RFU';})[0];
          var sheetBd=wb.SheetNames.filter(function(n){return fuNormKey(n)==='BD';})[0];
          if(sheetRfu||sheetBd){
            if(sheetRfu){ var aoaR=XLSX.utils.sheet_to_json(wb.Sheets[sheetRfu],{header:1,defval:'',raw:true});
              var headR=aoaR[0]||[], pairs=[];
              for(var c=0;c<headR.length;c++){ var hv=String(headR[c]==null?'':headR[c]).trim().toUpperCase().replace(/\s+/g,' ');
                if(hv&&hv!=='LOKASI UNIT'&&hv!=='NO'&&hv!=='LIST UNIT') pairs.push({col:c,nama:hv}); }
              if(!pairs.length) pairs=[0,1,2,3,4,5].map(function(j){ return {col:j*2+1,nama:['WORKSHOP HD','WORKSHOP FMC','PITSTOP SELATAN','PITSTOP TENGAH','PITSTOP UTARA','RANGKONG'][j]}; });
              aoaR.slice(2).forEach(function(a){ pairs.forEach(function(pr){
                var u=String(a&&a[pr.col]!=null?a[pr.col]:'').trim();
                if(u) R.push({STATUS:'RFU',CLUSTER:pr.nama,LOKASI:pr.nama,FT:u}); }); }); }
            if(sheetBd){ var aoaB=XLSX.utils.sheet_to_json(wb.Sheets[sheetBd],{header:1,defval:'',raw:true});
              var hiB=-1, iu=1, il=2;
              for(var i2=0;i2<Math.min(aoaB.length,10);i2++){ var hb=(aoaB[i2]||[]).map(function(c){return fuNormKey(c==null?'':c);});
                if(hb.indexOf('LIST_UNIT')>=0){ hiB=i2; iu=hb.indexOf('LIST_UNIT'); il=hb.indexOf('LOKASI_UNIT'); break; } }
              aoaB.slice(hiB<0?1:hiB+1).forEach(function(a){ if(!a) return;
                var u2=String(a[iu]==null?'':a[iu]).trim(); if(!u2) return;
                R.push({STATUS:'BD',LOKASI:il>=0?String(a[il]==null?'':a[il]).trim():'',FT:u2}); }); }
          } else
          wb.SheetNames.filter(function(n){return fuNormKey(n)!=='PETUNJUK';}).forEach(function(sn2){
            var aoa=XLSX.utils.sheet_to_json(wb.Sheets[sn2],{header:1,defval:'',raw:true}), hi=-1, head=null;
            for(var i=0;i<Math.min(aoa.length,20);i++){ var h=(aoa[i]||[]).map(function(c){return fuNormKey(c==null?'':c);});
              if(h.indexOf('FT')>=0||h.indexOf('NO_UNIT')>=0||h.indexOf('UNIT_HD')>=0||h.indexOf('KODE_UNIT')>=0){ hi=i; head=h; break; } }
            if(hi<0){ aoa.forEach(function(a){ (a||[]).forEach(function(c){
                var u=String(c==null?'':c).trim().toUpperCase().replace(/[\s\-_./]/g,'');
                if(/^(HD|H5|SRT)[0-9]/.test(u)) R.push({CLUSTER_SHEET:sn2,FT:String(c).trim()}); }); }); return; }
            aoa.slice(hi+1).forEach(function(a){ if(!a||!a.some(function(c){return c!==''&&c!=null;})) return;
              var o={CLUSTER_SHEET:sn2};
              head.forEach(function(nk,j){ if(nk&&!/^__EMPTY/.test(nk)) o[nk]=typeof a[j]==='string'?a[j].trim():a[j]; });
              if('TANGGAL' in o&&o.TANGGAL!=='') o.TANGGAL=fuDateKey(o.TANGGAL);
              R.push(o); }); }); }
        if(d.id==='GRS'){ var A=XLSX.utils.sheet_to_json(wb.Sheets[sn],{header:1,defval:'',raw:true});
          R=A.filter(function(a){ return /^\d{6,}$/.test(String(a[6]==null?'':a[6]).trim().replace(/\.0$/,''))&&upIsNum(a[9]); })
            .map(function(a){ return {md:String(a[6]).trim().replace(/\.0$/,''),item:String(a[7]==null?'1':a[7]).trim()||'1',
              TANGGAL:fuDateKey(a[8]),no_po:String(a[14]==null?'':a[14]).trim().replace(/\.0$/,''),
              storage:String(a[3]==null?'':a[3]).trim(),qty:a[9],amount:a[11],
              movement:String(a[4]==null?'':a[4]).trim(),material:String(a[1]==null?'':a[1]).trim(),
              teks:String(a[12]==null?'':a[12]).trim()}; })
            .map(function(r){ r.tanggal=r.TANGGAL; return r; });
          if(!R.length) R=sapTplRows(A,'GRS'); }   // file template sendiri (berheader) tetap terbaca
        if(d.id==='TRS'){ var A=XLSX.utils.sheet_to_json(wb.Sheets[sn],{header:1,defval:'',raw:true});
          R=A.filter(function(a){ return /^\d{6,}$/.test(String(a[6]==null?'':a[6]).trim().replace(/\.0$/,''))&&upIsNum(a[9]); })
            .map(function(a){ return {md:String(a[6]).trim().replace(/\.0$/,''),item:String(a[7]==null?'1':a[7]).trim()||'1',
              TANGGAL:fuDateKey(a[8]),storage:String(a[3]==null?'':a[3]).trim(),qty:a[9],
              movement:String(a[4]==null?'':a[4]).trim(),material:String(a[1]==null?'':a[1]).trim(),
              fm:/^FM-/i.test(String(a[22]==null?'':a[22]).trim())?String(a[22]).trim():'',shift:/^SHIFT-/i.test(String(a[22]==null?'':a[22]).trim())?String(a[22]).trim():'',
              teks:String(a[12]==null?'':a[12]).trim()}; })
            .map(function(r){ r.tanggal=r.TANGGAL; return r; });
          if(!R.length) R=sapTplRows(A,'TRS'); }   // file template sendiri (berheader) tetap terbaca
        if(d.id==='MPO'){ var A=XLSX.utils.sheet_to_json(wb.Sheets[sn],{header:1,defval:'',raw:true});
          var ix={po:2,del:4,tgl:6,vendor:7,mat:8,short:9,qty:10,sisa:14};
          for(var hi=0;hi<Math.min(A.length,20);hi++){ var hm={}; (A[hi]||[]).forEach(function(c,j){ var k=fuNormKey(c==null?'':c); if(k&&hm[k]==null) hm[k]=j; });
            if(hm.PURCHASING_DOCUMENT!=null&&hm.ORDER_QUANTITY!=null){ ix={po:hm.PURCHASING_DOCUMENT,del:hm.DELETION_INDICATOR,tgl:hm.DOCUMENT_DATE,
              vendor:hm.VENDOR_SUPPLYING_PLANT,mat:hm.MATERIAL,short:hm.SHORT_TEXT,qty:hm.ORDER_QUANTITY,sisa:hm.STILL_TO_BE_DELIVERED_QTY}; break; } }
          var sap=A.filter(function(a){ return /^\d{6,}$/.test(String(a[ix.po]==null?'':a[ix.po]).trim().replace(/\.0$/,''))&&upIsNum(a[ix.qty]); });
          if(sap.length) R=sap.map(function(a){ var short=String(a[ix.short]==null?'':a[ix.short]).trim();
            return {NO_PO:String(a[ix.po]).trim().replace(/\.0$/,''),DELETION:String(ix.del==null||a[ix.del]==null?'':a[ix.del]).trim(),
            TANGGAL_PO:fuDateKey(a[ix.tgl]),SUPPLIER:String(a[ix.vendor]==null?'':a[ix.vendor]).trim(),
            MATERIAL:short||String(a[ix.mat]==null?'':a[ix.mat]).trim(),TEXT_SOLAR:short,QTY_PO:a[ix.qty],SISA_PO:a[ix.sisa]}; }); }
        if(!R) R=XLSX.utils.sheet_to_json(wb.Sheets[sn],{defval:'',raw:true}).map(function(r){ var o={}; Object.keys(r).forEach(function(k){ var nk=fuNormKey(k); if(nk&&!/^__EMPTY/.test(nk)) o[nk]=typeof r[k]==='string'?r[k].trim():r[k]; });
            if('TANGGAL' in o) o.TANGGAL=fuDateKey(o.TANGGAL); ['JAM_START','JAM_STOP'].forEach(function(k){ if(k in o) o[k]=fuJam(o[k]); }); return o; })
          .filter(function(r){ return Object.keys(r).some(function(k){return r[k]!=='';}); });
        if(!R.length) throw new Error('File kosong');
        var hasDate=d.cols.indexOf('TANGGAL')>=0;
        var badD=(hasDate&&!d.skipBadRows)?R.filter(function(r){return !/^\d{4}-\d{2}-\d{2}$/.test(r.TANGGAL||'');}).length:0;
        var vErr=d.validate?d.validate(R):'';
        var built=d.build(R);
        jobs=built.filter(function(j){return j.rows.length;});
        var sk=built.skipped||[];
        var ds=R.map(function(r){return r.TANGGAL;}).filter(function(x){return /^\d{4}-\d{2}-\d{2}$/.test(x);}).sort();
        var n=jobs.reduce(function(a,j){return a+j.rows.length;},0);
        info.innerHTML='<b>'+esc(file.name)+'</b> · '+n0(R.length)+' baris'+(ds.length?' · '+fdate(ds[0])+' – '+fdate(ds[ds.length-1]):'')+
          (badD?'<br><span class="neg">'+badD+' baris tanggal tidak terbaca</span>':'')+(vErr?'<br><span class="neg">'+esc(vErr)+'</span>':'')+
          (sk.length?'<br><span class="neg">'+sk.slice(0,5).map(function(x){ return esc('Baris '+x.baris+': '+(x.unit?x.unit+' — ':'')+x.alasan); }).join('<br>')+(sk.length>5?'<br>…dan '+(sk.length-5)+' baris lagi gagal':'')+'</span>':'')+(n?'':'<br><span class="neg">Tidak ada data yang bisa diupload</span>');
        jobs.range=ds.length?[ds[0],ds[ds.length-1]]:null; btn.disabled=!n||!!badD||!!vErr;
        if(d.id==='SLH'&&built.preview&&built.preview.baru){ var pv=built.preview;
          var locTxt=Object.keys(pv.perLokasi).map(function(k){return esc(k)+' '+pv.perLokasi[k];}).join(' · ');
          info.insertAdjacentHTML('beforeend','<br><b>Preview RFU/BD (belum tersimpan)</b>'+
            (locTxt?'<br>'+locTxt:'')+'<br>BD: '+pv.bd+' unit'+
            (pv.duplikat.length?'<br><span class="neg">Duplikat dilewati: '+esc(pv.duplikat.join(', '))+'</span>':'')+
            (pv.konflik.length?'<br><span class="neg">Ada di RFU + BD (dipakai BD): '+esc(pv.konflik.join(', '))+'</span>':'')+
            '<br><label>Tanggal <input type="date" id="slhTgl" value="'+slahdToday()+'"></label> '+
            '<label>Shift <select id="slhShift"><option value="1">Shift 1</option><option value="2">Shift 2</option></select></label>');
        }
      }catch(err){ info.innerHTML='<span class="neg">'+esc(err.message)+'</span>'; } };
      fr.readAsArrayBuffer(file); };
    $('#ffile'+d.id).onchange=function(){ if(this.files[0]) read(this.files[0]); this.value=''; };
    ['dragenter','dragover'].forEach(function(ev){dz.addEventListener(ev,function(e){e.preventDefault();dz.classList.add('over');});});
    ['dragleave','drop'].forEach(function(ev){dz.addEventListener(ev,function(e){e.preventDefault();dz.classList.remove('over');});});
    dz.addEventListener('drop',function(e){var f=e.dataTransfer&&e.dataTransfer.files[0]; if(f) read(f);});
    btn.onclick=function(){ if(!jobs) return; btn.disabled=true; var N=150, total=jobs.reduce(function(a,j){return a+j.rows.length;},0), done=0;
      if(d.save){ var rows=jobs.reduce(function(a,j){ return a.concat(j.rows); },[]);
        d.save(rows,function(n){ bar.style.width=Math.round(n/total*100)+'%'; }).then(function(res){ bar.style.width='100%';
          if(res.saved) info.insertAdjacentHTML('beforeend','<br><span class="u-ok">\u2714 '+n0(res.saved)+' data tersimpan</span>');
          if(res.warnings&&res.warnings.length){ info.insertAdjacentHTML('beforeend','<br><span class="u-warn">'+res.warnings.slice(0,5).map(function(x){ return esc(x); }).join('<br>')+(res.warnings.length>5?'<br>…dan '+(res.warnings.length-5)+' peringatan lagi':'')+'</span>'); }
          if(res.errors.length){ info.insertAdjacentHTML('beforeend','<br><span class="neg">'+res.errors.slice(0,5).map(function(x){ return esc(x); }).join('<br>')+(res.errors.length>5?'<br>\u2026dan '+(res.errors.length-5)+' baris lagi gagal':'')+'</span>'); btn.disabled=false; btn.textContent='Coba lagi'; }
          else { info.insertAdjacentHTML('beforeend','<br><span class="u-ok">\u2714 '+n0(res.saved)+' data tersimpan</span>'); F.init=null; fuInit(); toast(d.t+' berhasil diupload'); jobs=null; }
        }).catch(function(e){ info.insertAdjacentHTML('beforeend','<br><span class="neg">Gagal: '+esc(e.message||e)+'</span>'); btn.disabled=false; btn.textContent='Coba lagi'; });
        return; }
      var sum={inserted:0,replaced:0,skipped:0,failed:0,multiMatch:0,warnings:[]};
      var next=function(ji,i){ if(ji>=jobs.length){ bar.style.width='100%';
          var msg=d.id==='TRF' ? n0(sum.inserted)+' baru · '+n0(sum.replaced)+' replace · '+n0(sum.skipped)+' dilewati · '+n0(sum.failed)+' gagal' : d.id==='MPO' ? n0(sum.inserted)+' PO baru · '+n0(sum.replaced)+' PO di-update' : n0(total)+' data tersimpan';
          info.insertAdjacentHTML('beforeend','<br><span style="color:var(--ok)">✔ '+msg+'</span>'+(sum.warnings.length?'<br><span style="color:var(--warn,#b45309)">'+sum.warnings.slice(0,5).map(esc).join('<br>')+(sum.warnings.length>5?'<br>…dan '+(sum.warnings.length-5)+' peringatan lagi':'')+'</span>':'')); F.init=null; fuInit(); toast(d.t+' berhasil diupload');
          if(jobs.range){ if(d.id==='PEN') F.recvRng=jobs.range; if(d.id==='TRF') F.trfRng=jobs.range; if(d.id==='FM'||d.id==='SND') F.ftRng=jobs.range; } jobs=null; return; }
        var j=jobs[ji]; if(i>=j.rows.length) return next(ji+1,0);
        (j.t==='GRSAP'?run('apiGrSapSave',S.token,j.rows.slice(i,i+N)):j.t==='TRFSAP'?run('apiTrfSapSave',S.token,j.rows.slice(i,i+N)):run('apiFuelSave',S.token,j.t,j.rows.slice(i,i+N),j.t==='TRANSFER'?{upload:true}:undefined)).then(function(res){ var sm=res&&res.summary; if(sm){ sum.inserted+=sm.inserted||0; sum.replaced+=sm.replaced||0; sum.skipped+=sm.skipped||0; sum.failed+=sm.failed||0; sum.multiMatch+=sm.multiMatch||0; sum.warnings=sum.warnings.concat(sm.warnings||[]); } done+=Math.min(N,j.rows.length-i); bar.style.width=Math.round(done/total*100)+'%'; next(ji,i+N); })
          .catch(function(e){ sum.failed+=Math.min(N,j.rows.length-i); info.insertAdjacentHTML('beforeend','<br><span class="neg">Gagal di '+j.t+' baris '+(i+2)+': '+esc(e.message||e)+' ('+n0(sum.inserted)+' baru · '+n0(sum.replaced)+' replace · '+n0(sum.failed)+' gagal)</span>'); btn.disabled=false; btn.textContent='Coba lagi'; jobs=jobs.slice(ji); jobs[0].rows=jobs[0].rows.slice(i); });
      };
      next(0,0); };
  });
}

/* ================== UPLOAD MASTER UNIT (kartu MST: baca file -> pratinjau dry-run -> Simpan) ================== */
function bindMasterUpload(){
  var d=UPF.filter(function(x){return x.id==='MST';})[0]; if(!d) return;
  var info=$('#finfoMST'), btn=$('#fgoMST'), bar=$('#fprogMST'), dz=$('#fdropMST');
  if(!info||!btn||!dz) return;
  $('#ftplMST').onclick=function(){ upTemplate(d); };
  var rows=null, allRows=null, skipped=[], missingCols=[], fileName='', step='read';   // step: 'read' (pilih file) -> 'dry' (pratinjau) -> 'save' (simpan)
  // rows = baris valid (yang dikirim saat Simpan); allRows = semua baris file (yang dikirim saat Pratinjau, supaya server menghitung total ditolak); missingCols = kolom template yang tidak ada di file (peringatan F4, harus tetap tampil di pratinjau)
  var reqCols=['KODE_UNIT_SS6_SAP','KODE_UNIT_STANDAR'];
  var mAktif=function(v){ if(v===''||v==null) return true; if(v===true||v===1) return true; if(v===false||v===0) return false;
    var s=String(v).trim().toLowerCase();
    return ['aktif','ya','1','true'].indexOf(s)>=0||['tidak aktif','tidak','0','false'].indexOf(s)>=0; };
  var errLines=function(list,n){ return list.slice(0,n||5).map(function(x){ return esc('Baris '+x.baris+': '+(x.unit?x.unit+' — ':'')+x.alasan); }).join('<br>')+(list.length>(n||5)?'<br>…dan '+(list.length-(n||5))+' baris lagi':''); };
  var read=function(file){ btn.disabled=true; bar.style.width='0'; step='read'; btn.textContent='Upload MASTER UNIT'; info.textContent='Membaca file…';
    var fr=new FileReader(); fr.onload=function(e){ try{
      var wb=XLSX.read(new Uint8Array(e.target.result),{type:'array'});
      var sn=wb.SheetNames.filter(function(n){return fuNormKey(n)!=='PETUNJUK';})[0]; if(!sn) throw new Error('Sheet data tidak ada');
      var aoa=XLSX.utils.sheet_to_json(wb.Sheets[sn],{header:1,raw:true,defval:''});
      var hi=-1, head=null;   // deteksi header di 20 baris pertama (file lama: header baris 3; template baru: baris 1)
      for(var i=0;i<Math.min(aoa.length,20);i++){ var h=aoa[i].map(function(c){return fuNormKey(c);});
        if(reqCols.every(function(c){return h.indexOf(c)>=0;})){ hi=i; head=h; break; } }
      if(hi<0) throw new Error('Header tidak ketemu. Kolom wajib: KODE UNIT SS6 & SAP, KODE UNIT STANDAR');
      var missing=d.cols.filter(function(c){return head.indexOf(fuNormKey(c))<0;});
      var R=[];
      for(var r=hi+1;r<aoa.length;r++){ var src=aoa[r]; if(!src.some(function(v){return v!==''&&v!=null;})) continue;
        var o={baris:r+1};
        head.forEach(function(k,j){ if(!k||/^__EMPTY/.test(k)) return; var v=src[j]; o[k]=typeof v==='string'?v.trim():v; });
        R.push(o); }
      if(!R.length) throw new Error('File kosong');
      if(R.length>2000) throw new Error('Terlalu banyak baris (maks. 2.000)');
      var valid=[]; skipped=[];   // cek murah di client (server cek ulang semuanya)
      R.forEach(function(o){ var al=String(o.KODE_UNIT_SS6_SAP==null?'':o.KODE_UNIT_SS6_SAP).trim(), st=String(o.KODE_UNIT_STANDAR==null?'':o.KODE_UNIT_STANDAR).trim();
        if(!al){ skipped.push({baris:o.baris,unit:st,alasan:'KODE UNIT SS6 & SAP wajib diisi'}); return; }
        if(!st){ skipped.push({baris:o.baris,unit:al,alasan:'KODE UNIT STANDAR wajib diisi'}); return; }
        if(!mAktif(o.AKTIF)){ skipped.push({baris:o.baris,unit:al,alasan:'AKTIF harus Aktif / Tidak Aktif / Ya / Tidak / 1 / 0'}); return; }
        valid.push(o); });
      rows=valid; allRows=R; missingCols=missing; fileName=file.name;
      info.innerHTML='<b>'+esc(file.name)+'</b> · '+n0(R.length)+' baris'+(missing.length?'<br><span class="neg">Kolom tidak ada (nilai lama dipertahankan): '+esc(missing.join(', '))+'</span>':'')+
        (skipped.length?'<br><span class="neg">'+errLines(skipped)+'</span>':'')+(valid.length?'':'<br><span class="neg">Tidak ada data yang bisa diupload</span>');
      btn.disabled=!valid.length; btn.textContent='Pratinjau Dampak'; step='dry';
    }catch(err){ info.innerHTML='<span class="neg">'+esc(err.message)+'</span>'; } };
    fr.readAsArrayBuffer(file); };
  $('#ffileMST').onchange=function(){ if(this.files[0]) read(this.files[0]); this.value=''; };
  ['dragenter','dragover'].forEach(function(ev){dz.addEventListener(ev,function(e){e.preventDefault();dz.classList.add('over');});});
  ['dragleave','drop'].forEach(function(ev){dz.addEventListener(ev,function(e){e.preventDefault();dz.classList.remove('over');});});
  dz.addEventListener('drop',function(e){var f=e.dataTransfer&&e.dataTransfer.files[0]; if(f) read(f);});
  btn.onclick=function(){ if(!rows) return; btn.disabled=true;
    if(step==='dry'){
      // Dry-run kirim SEMUA baris file (bukan hanya yang lolos cek client): server yang
      // menghitung total ditolak (error parse + perencanaan) dan menaruh semua baris
      // DITOLAK beserta alasannya di tabel pratinjau — tidak ada lagi teks merah terpisah.
      run('apiMasterUpload',S.token,allRows||rows,true,fileName).then(function(res){
        var pv=res.preview||[];
        var chipA=function(a){ return a==='BARU'?chip('BARU','ok'):a==='DITOLAK'?chip('DITOLAK','bad'):'UPDATE'; };
        info.innerHTML='<b>'+esc(fileName)+'</b> · Pratinjau dampak (belum tersimpan):<br>'+
          'BARU: <b>'+n0(res.baru)+'</b> unit · ALIAS BARU: <b>'+n0(res.baruAlias)+'</b> · UPDATE: <b>'+n0(res.diperbarui)+'</b> · DITOLAK: <b>'+n0(res.dilewati)+'</b>'+
          ((res.ditolakParse>0&&res.ditolakRencana>0)?' <span class="neg">('+n0(res.ditolakParse)+' sebelum dikirim · '+n0(res.ditolakRencana)+' saat perencanaan)</span>':'')+
          (missingCols.length?'<br><span class="neg">Kolom tidak ada (nilai lama dipertahankan): '+esc(missingCols.join(', '))+'</span>':'')+
          (pv.length?'<table class="mst-prev u-mt8"><thead><tr><th>Baris</th><th>KODE UNIT SS6 &amp; SAP</th><th>KODE UNIT STANDAR</th><th>Aksi</th><th>Keterangan</th></tr></thead><tbody>'+
            pv.map(function(p){ return '<tr><td class="c num">'+p.baris+'</td><td class="mono">'+esc(p.alias||'')+'</td><td class="mono"><b>'+esc(p.std||'')+'</b></td><td class="c">'+chipA(p.aksi)+'</td><td>'+esc(p.alasan||'')+'</td></tr>'; }).join('')+'</tbody></table>':'')+
          ((res.peringatan||[]).length?'<br><span class="u-warn">'+errLines(res.peringatan)+'</span>':'');
        btn.disabled=false; btn.textContent='Simpan ke Master Unit'; step='save';
      }).catch(function(e){ info.insertAdjacentHTML('beforeend','<br><span class="neg">Gagal: '+esc(e.message||e)+'</span>'); btn.disabled=false; });
      return;
    }
    run('apiMasterUpload',S.token,rows,false,fileName).then(function(res){
      bar.style.width='100%';
      var msg='✔ '+n0(res.baru)+' unit baru · '+n0(res.baruAlias)+' alias baru · '+n0(res.diperbarui)+' diperbarui'+(res.unitIdDiperbarui?' · '+n0(res.unitIdDiperbarui)+' unit_id SS6/SAP/HM diperbarui':'');
      info.insertAdjacentHTML('beforeend','<br><span class="u-ok">'+esc(msg)+'</span>');
      if((res.errors||[]).length) info.insertAdjacentHTML('beforeend','<br><span class="neg">'+errLines(res.errors)+'</span>');
      if((res.peringatan||[]).length) info.insertAdjacentHTML('beforeend','<br><span class="u-warn">'+errLines(res.peringatan)+'</span>');
      S.master=null; S.dirty++; showDirty(); F.init=null; fuInit(); toast('MASTER UNIT berhasil diupload'); rows=null; step='read'; btn.textContent='Upload MASTER UNIT';
    }).catch(function(e){ info.insertAdjacentHTML('beforeend','<br><span class="neg">Gagal: '+esc(e.message||e)+'</span>'); btn.disabled=false; btn.textContent='Coba lagi'; });
  };
}

function bindUpload(){
  bindFuelUpload();
  bindMasterUpload();
  ['SS6','SAP'].forEach(function(t){
    $('#file'+t).onchange=function(){ if(this.files[0]) parseFile(t,this.files[0]); };
    var dz=$('#drop'+t);
    ['dragenter','dragover'].forEach(function(ev){dz.addEventListener(ev,function(e){e.preventDefault();dz.classList.add('over');});});
    ['dragleave','drop'].forEach(function(ev){dz.addEventListener(ev,function(e){e.preventDefault();dz.classList.remove('over');});});
    dz.addEventListener('drop',function(e){var f=e.dataTransfer&&e.dataTransfer.files[0]; if(f) parseFile(t,f);});
    $('#tpl'+t).onclick=function(){ run('apiUploadConfig',S.token).then(function(cfg){
      var ws=XLSX.utils.aoa_to_sheet([cfg[t]]), wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,ws,t); XLSX.writeFile(wb,'TEMPLATE_UPLOAD_'+t+'.xlsx'); }).catch(fail); };
    $('#go'+t).onclick=function(){ doUpload(t); };
  });
  var sd=$('#sheetApkDl'); if(sd) sd.onclick=function(){ fetch('/api/presisi/spreadsheet-apk.csv',{headers:{Authorization:'Bearer '+S.token}}).then(function(r){ if(!r.ok) throw new Error('Download gagal'); return r.blob(); }).then(function(b){ var a=document.createElement('a'); a.href=URL.createObjectURL(b); a.download='spreadsheet-apk-refueling.csv'; a.click(); setTimeout(function(){URL.revokeObjectURL(a.href);},4000); }).catch(fail); };
  $('#perSave').onclick=function(){loading(true,'Menyimpan periode & menghitung ulang…');
    run('apiSetPeriode',S.token,$('#perIn').value).then(function(r){toast('Periode '+r.periode+' disimpan');return loadMonth(r.periode);}).catch(fail);};
}
var REQ={SS6:['Unit','Date','Vol','Gas Station'],SAP:['Storage Location','Qty in Un. of Entry','Order','Document Date','Text']};
function nh(s){return String(s==null?'':s).replace(/\s+/g,' ').trim().toLowerCase();}
function parseFile(t,file){
  var info=$('#info'+t); info.textContent='Membaca file…'; $('#go'+t).disabled=true;
  run('apiUploadConfig',S.token).then(function(cfg){
    var exp=cfg[t];
    var fr=new FileReader();
    fr.onload=function(e){
      try{
        var wb=XLSX.read(new Uint8Array(e.target.result),{type:'array',cellDates:true});
        var ws=wb.Sheets[wb.SheetNames[0]];
        var aoa=XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:''});
        var req=REQ[t].map(nh), hi=-1;
        for(var i=0;i<Math.min(aoa.length,20);i++){var h=aoa[i].map(nh); if(req.every(function(r){return h.indexOf(r)>=0;})){hi=i;break;}}
        if(hi<0) throw new Error('Header '+t+' tidak ketemu. Kolom wajib: '+REQ[t].join(', '));
        var head=aoa[hi].map(nh), map=[], seen={}, missing=[];
        exp.forEach(function(name){var k=nh(name); seen[k]=(seen[k]||0); var idx=-1,c=0;
          for(var j=0;j<head.length;j++) if(head[j]===k){ if(c===seen[k]){idx=j;break;} c++; }
          seen[k]++; map.push(idx); if(idx<0) missing.push(name);});
        var rows=[];
        for(var r=hi+1;r<aoa.length;r++){var src=aoa[r]; if(!src.some(function(v){return v!==''&&v!=null;})) continue;
          rows.push(map.map(function(j){return j<0?'':cellOut(src[j]);}));}
        UP[t]=rows;
        var dates={}; var di=exp.indexOf(t==='SS6'?'Date':'Document Date');
        rows.forEach(function(x){var v=String(x[di]||''); if(v) dates[v]=1;});
        var dk=Object.keys(dates).sort();
        info.innerHTML='<b>'+esc(file.name)+'</b> · '+nf.format(rows.length)+' baris'+(dk.length?' · tanggal '+esc(dk[0])+' s/d '+esc(dk[dk.length-1]):'')+
          (missing.length?'<br><span class="neg">Kolom tidak ada (nilai lama dipertahankan): '+esc(missing.join(', '))+'</span>':'<br><span class="u-ok">✔ Semua kolom cocok</span>');
        $('#go'+t).disabled=!rows.length;
      }catch(err){info.innerHTML='<span class="neg">'+esc(err.message)+'</span>';}
    };
    fr.readAsArrayBuffer(file);
  }).catch(fail);
}
function p2(n){return String(n).padStart(2,'0');}
function cellOut(v){
  if(v instanceof Date){ var d=new Date(Math.round(v.getTime()/1000)*1000);
    if(d.getFullYear()<1901) return p2(d.getHours())+':'+p2(d.getMinutes())+':'+p2(d.getSeconds());
    return d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate()); }
  return v;
}
function doUpload(t){
  var rows=UP[t]; if(!rows) return;
  confirmBox('Upload data '+t+'?',nf.format(rows.length)+' baris akan masuk. Kunci sama = di-update, data lain tetap.',function(){
    var CH=3000, i=0, prog=$('#prog'+t), btn=$('#go'+t); btn.disabled=true;
    loading(true,'Upload '+t+'…');
    run('apiUploadStart',S.token,t,rows.length).then(function next(){
      if(i>=rows.length){ loading(true,'Menghitung tabel bantu & rekap…'); return run('apiUploadFinish',S.token,t); }
      var part=rows.slice(i,i+CH);
      return run('apiUploadChunk',S.token,t,i,part).then(function(){i+=part.length; prog.style.width=(i/rows.length*100)+'%'; $('#loadingTxt').textContent='Upload '+t+' '+nf.format(i)+' / '+nf.format(rows.length); return next();});
    }).then(function(r){
      loading(false); toast(t+' berhasil di-upload. Periode '+r.periode+' · kode belum di list: '+r.belumKode,5000);
      $('#info'+t).innerHTML+='<br><b class="u-ok">✔ Tersimpan ('+nf.format(rows.length)+' baris)</b>'; UP[t]=null;
      return loadMonth(r.periode);
    }).catch(fail).finally(function(){btn.disabled=true;});
  });
}

/* ================== EXPORT TABEL ================== */
function cellVal(td){
  var b=td.querySelector('button'); if(b&&!td.textContent.replace(/Edit|Hapus|Update|Transaksi|Pakai|Export/g,'').trim()) return '';
  var inp=td.querySelector('input,select'); var s=inp?inp.value:(td.querySelector('.pf-d')&&td.firstChild?td.firstChild.textContent:td.textContent); s=String(s||'').replace(/✎/g,'').replace(/\s+/g,' ').trim();
  if(s==='-') return '';
  if(/^-?\d{1,3}(\.\d{3})*(,\d+)?$/.test(s)) return Number(s.replace(/\./g,'').replace(',','.'));
  return s; }
function tblAoa(t){ var grid=[];
  t.querySelectorAll('tr').forEach(function(tr,ri){ grid[ri]=grid[ri]||[]; var ci=0;
    Array.prototype.forEach.call(tr.children,function(td){ while(grid[ri][ci]!==undefined) ci++;
      var v=cellVal(td), cs=td.colSpan||1, rs=td.rowSpan||1;
      for(var r=0;r<rs;r++){ grid[ri+r]=grid[ri+r]||[]; for(var c=0;c<cs;c++) grid[ri+r][ci+c]=(r===0&&c===0)?v:(r>0&&c===0?v:''); }
      ci+=cs; }); });
  return grid.map(function(r){ var o=[]; for(var i=0;i<r.length;i++) o.push(r[i]===undefined?'':r[i]); return o; }); }
function exportCard(c){
  var h3=c.querySelector('h3'), h2=$('#page h2');
  var title=((h3?h3.firstChild&&h3.firstChild.textContent||h3.textContent:'')||(h2?h2.textContent:'')||'DATA').replace(/⬇\s*Export/g,'').trim();
  var aoa=[[title]];
  c.querySelectorAll('table').forEach(function(t,i){ if(t.closest('.modal')&&!c.closest('.modal')) return; aoa.push([]); aoa=aoa.concat(tblAoa(t)); });
  var ws=XLSX.utils.aoa_to_sheet(aoa), wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,ws,'DATA');
  var nm=((h2&&!c.closest('.modal')?h2.textContent+' - ':'')+title).replace(/[\\\/:*?"<>|]+/g,' ').replace(/\s+/g,' ').trim().slice(0,90);
  XLSX.writeFile(wb,nm+'.xlsx'); toast('Export: '+nm+'.xlsx');
}
function addExports(root){ if(!root) return;
  root.querySelectorAll('.card').forEach(function(c){ if(c.hasAttribute('data-noxp')||c.querySelector('.xp')||!c.querySelector('table')) return;
    var b=document.createElement('button'); b.type='button'; b.className='btn ghost sm xp'; b.textContent='⬇ Export';
    b.onclick=function(e){e.stopPropagation(); exportCard(c);};
    var bar=c.querySelector(':scope > .tb-bar'), h=c.querySelector(':scope > h3');
    if(h){ var tl=h.querySelector('.tools'); (tl||h).appendChild(b); }
    else if(bar) bar.appendChild(b);
    else { var x=document.createElement('div'); x.className='xp-bar'; x.appendChild(b); c.insertBefore(x,c.firstChild); } }); }
(function(){ var tm; var ob=new MutationObserver(function(){ clearTimeout(tm); tm=setTimeout(function(){ addExports($('#page')); addExports($('#modalRoot')); },80); });
  ob.observe($('#page'),{childList:true,subtree:true}); ob.observe($('#modalRoot'),{childList:true,subtree:true}); })();

/* ================== MODAL ================== */
function modal(title,body,foot){
  $('#modalRoot').innerHTML='<div class="modal-bg u-m0"><div class="modal" role="dialog" aria-modal="true"><div class="mh"><h3>'+esc(title)+'</h3><button class="x" data-close aria-label="Tutup">×</button></div><div class="mb">'+body+'</div>'+(foot?'<div class="mf">'+foot+'</div>':'')+'</div></div>';
  var bg=$('#modalRoot .modal-bg');
  bg.addEventListener('click',function(e){ if(e.target===bg||e.target.closest('[data-close]')) closeModal(); });
}
function closeModal(){$('#modalRoot').innerHTML='';}
function confirmBox(title,msg,ok){
  modal(title,'<p>'+esc(msg)+'</p>','<button class="btn ghost" data-close>Batal</button><button class="btn" id="cOk">Ya, lanjutkan</button>');
  $('#cOk').onclick=function(){closeModal();ok();};
}
document.addEventListener('keydown',function(e){if(e.key==='Escape') closeModal();});

/* ================== BIND PER HALAMAN ================== */
function bindPage(p){
  var el=$('#page'); el.onclick=null;
  bindPM();
  if(p==='bulanan'){ ['blQ','blJ','blO','blS'].forEach(function(id){$('#'+id).addEventListener('input',renderBl);}); bindRng('bl',renderBl); renderBl(); }
  if(p==='unit'){ ['unQ','unJ','unO','unS'].forEach(function(id){$('#'+id).addEventListener('input',renderUnit);}); bindRng('un',renderUnit); renderUnit(); $('#unXlsAll').onclick=txXlsUnits; }
  if(p==='ft'){ bindRng('ft',renderFT); renderFT(); }
  if(p==='daily'){ tcOpt(el.querySelector('.tc table'),[2,3,9,10]); el.querySelectorAll('tr[data-d]').forEach(function(tr){tr.onclick=function(){openDay(Number(tr.dataset.d));};}); }
  if(p==='belum'){ el.querySelectorAll('[data-b]').forEach(function(b){b.onclick=function(){var g=S.B[Number(b.dataset.b)];
    unitForm({alias:g.asli,std:''},{title:'Update Unit · '+g.asli,
      info:'Kode <b>'+esc(g.asli)+'</b> dari '+g.src+' belum ada di Master Unit ('+nf.format(g.trx)+' trx · '+nf.format(Math.round(g.lit))+' liter). Pilih rekomendasi bila unitnya sama, atau isi manual untuk unit baru.',
      onSaved:function(d){S.saved[g.src+'|'+g.asli]=d.std.toUpperCase(); prepare(); if(S.page==='belum') render();}});};}); }
  if(p==='bulanan'||p==='unit'){ el.onclick=function(e){var tr=e.target.closest('tr[data-u]'); if(tr) openUnit(Number(tr.dataset.u));}; }
}

/* ================== TRACKING PROGRESS (kerangka) ================== */
function pgTrack(){
  if(S.token&&S.mode==='GENERAL') baWordingLoad();
  if(S.page==='tp-1') return pgPP();
  if(S.page==='tp-4') return pgPFM();
  if(S.page==='tp-bast') return pgBast();
  if(S.page==='tp-rekapan') return pgRekapan();
  if(S.page==='tp-backcharge') return pgBaBackcharge();
  if(S.page==='tp-she22b-rekap') return pgShe22b('rekap');
  if(S.page==='tp-she22b-takeout') return pgShe22b('takeout');
  if(S.page==='tp-she22b-dihitung') return pgShe22b('dihitung');
  if(S.page==='tp-8'||S.page==='tp-11'||S.page==='tp-12') return pgBaStockRencana();
  if(BAU_PAGES.indexOf(bauKey())>=0) return pgBaUnit();
  var b=document.querySelector('#tabs button[data-p="'+S.page+'"]'), el=$('#page'); el.onclick=null;
  var t=b?b.textContent.trim():'', sec=b?b.dataset.s:'';
  el.innerHTML=pageH(esc(t),'Berita Acara'+(sec?' · '+esc(sec):''),baSelHtml()+chip('Belum tersedia','mute'))+
    '<div class="card tp-ph">'+uiEmpty(esc(t)+' belum tersedia di aplikasi','Sementara dibuat di luar aplikasi.')+'</div>';
  baSelBind();
}
var BA_LH={h:(typeof location!=="undefined"?location.origin:"")+"/img/ba-header.jpg",f:(typeof location!=="undefined"?location.origin:"")+"/img/ba-footer.jpg"};
/* Print hanya sesudah header/footer/QR termuat: print 700ms tetap bisa mendahului gambar di jendela baru -> kop hilang di PDF. */
function baPrintWin(w){ var t0=Date.now(); var go=function(){ try{ var im=w.document.images,ok=true; for(var i=0;i<im.length;i++) if(!im[i].complete) ok=false; if(!ok&&Date.now()-t0<6000){ setTimeout(go,150); return; } w.focus(); w.print(); }catch(e){} }; setTimeout(go,350); }
/* Aturan print BA (Ocep 2026-12-26): header/footer tetap sama di tiap lembar,
   isi lanjut ke lembar berikutnya, tidak kepotong. Semua template BA/RKB/Form/
   Rekapan/Kelengkapan memakai lembar .pg ini; blok isi dipecah per baris/blok
   utuh (ringkasan & tanda tangan tidak terbelah) sebelum masuk lembar. */
function baPaginate(blocks,cap){
  cap=cap||205; var pages=[],cur='',used=0;
  (blocks||[]).forEach(function(b){
    var h=Math.min(b.h||0,cap);
    if(cur&&used+h>cap){ pages.push(cur); cur=''; used=0; }
    cur+=b.html; used+=h;
  });
  if(cur||!pages.length) pages.push(cur);
  return pages;
}
function baDoc(title,pages,css,note){
  return '<!doctype html><html><head><meta charset="utf-8"><base href="'+(typeof location!=='undefined'?location.origin:'https://fuelppabib.web.id')+'/"><title>'+title+'</title><style>'+
    '@page{size:A4 portrait;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0}'+
    'body{font-family:Calibri,Carlito,"Segoe UI",Arial,sans-serif;color:#111;-webkit-print-color-adjust:exact;print-color-adjust:exact}'+
    '.pg{position:relative;width:210mm;height:296.5mm;overflow:hidden;background:#fff;page-break-after:always;break-after:page}.pg:last-child{page-break-after:auto;break-after:auto}'+
    '.hd{position:absolute;top:0;left:0;width:210mm;height:37mm;overflow:hidden}.hd img{width:210mm;height:37mm;object-fit:contain;object-position:top center;display:block}'+
    '.ft{position:absolute;bottom:0;left:0;width:210mm;height:31mm;overflow:hidden}.ft img{position:absolute;bottom:0;left:0;width:210mm;height:31mm;object-fit:contain;object-position:bottom center;display:block}'+
    '.bd{position:absolute;top:40mm;left:14mm;right:14mm;bottom:37mm;overflow:hidden}'+
    '.nt{position:absolute;bottom:32mm;left:14mm;right:14mm;z-index:3;font-size:7.5pt;color:#777;display:flex;justify-content:space-between}'+
    'tr{break-inside:avoid}'+(css||'')+
    '@media screen{body{background:#7d8590;padding:16px 0}.pg{margin:0 auto 16px;box-shadow:0 2px 12px rgba(0,0,0,.35)}}'+
    '</style></head><body>'+pages.map(function(c,i){
      return '<div class="pg"><div class="hd"><img src="'+BA_LH.h+'"></div><div class="bd">'+c+'</div>'+
        (note?'<div class="nt">'+note(i,pages.length)+'</div>':'')+
        '<div class="ft"><img src="'+BA_LH.f+'"></div></div>';
    }).join('')+'</body></html>';
}

/* ================== TRACKING PROGRESS: BA DATA PRESISI ================== */
function lsGet(k){ try{ return JSON.parse(localStorage.getItem(k)||'null'); }catch(e){ return null; } }
function lsSet(k,v){ try{ localStorage.setItem(k,JSON.stringify(v)); }catch(e){} }
function ppTone(v){ return v>=0.98?'ok':v>=0.9?'warn':'bad'; }               // same thresholds as ppCol, as a token class
function svgDonut(v,label){ var r=54,c=2*Math.PI*r; v=Math.max(0,Math.min(1,v||0));
  return '<svg viewBox="0 0 140 140" class="donut"><circle class="ch-trk" cx="70" cy="70" r="'+r+'" fill="none" stroke-width="15"/>'+
    '<circle class="ch-l'+ppTone(v)+'" cx="70" cy="70" r="'+r+'" fill="none" stroke-width="15" stroke-linecap="round" stroke-dasharray="'+(c*v).toFixed(1)+' '+c.toFixed(1)+'" transform="rotate(-90 70 70)"/>'+
    '<text class="ch-lbl" x="70" y="72" text-anchor="middle" font-size="21" font-weight="700">'+(v*100).toFixed(1).replace('.',',')+'%</text>'+
    '<text class="ch-ax" x="70" y="91" text-anchor="middle" font-size="9">'+label+'</text></svg>'; }
/* ---- tera: sounding (cm) -> liter, sama dengan rumus HITUNG TERA ---- */
var TERA={};
function teraGet(code){ if(!TERA[code]) TERA[code]=run('apiFuelTera',S.token,code).catch(function(e){ delete TERA[code]; throw e; }); return TERA[code]; }
function teraCalc(T,snd,temp){ var s=num(snd); if(!T||!T.vals||s==='') return ''; var i=Math.floor((s+(T.koef||0))*10+1e-6); if(i<0||i>=T.vals.length||T.vals[i]==null) return '';
  var t=num(temp), f=t===''?1:1+0.0000348*(t-34); return Math.round(T.vals[i]*f); }
function teraBind(sndEl,qtyEl,code,tempEl,after){ teraGet(code).then(function(T){ if(!T||!T.vals) return; qtyEl.readOnly=true; qtyEl.classList.add('auto'); qtyEl.title='Otomatis dari tabel tera';
    var go=function(){ var q=teraCalc(T,sndEl.value,tempEl?tempEl.value:''); qtyEl.value=q===''?'':q; if(after) after(); };
    sndEl.addEventListener('input',go); if(tempEl) tempEl.addEventListener('input',go); if(sndEl.value!=='') go(); }).catch(function(){}); }
function svgSpark(L){ if(!L.length) return ''; var W=150,H=34,n=L.length, mn=Math.min.apply(null,L.map(function(x){return x.p;}).concat([0.9]));
  var x=function(i){return n<2?W/2:i*(W-4)/(n-1)+2;}, y=function(p){return H-3-((p-mn)/((1-mn)||1))*(H-6);};
  var pts=L.map(function(o,i){return x(i).toFixed(1)+','+y(o.p).toFixed(1);}).join(' ');
  return '<svg viewBox="0 0 '+W+' '+H+'" class="spark"><polyline class="ch-l1" points="'+pts+'" fill="none" stroke-width="2" stroke-linejoin="round"/>'+L.map(function(o,i){return '<circle class="ch-s'+ppTone(o.p)+'" cx="'+x(i).toFixed(1)+'" cy="'+y(o.p).toFixed(1)+'" r="2.4"><title>Tgl '+o.d+': '+(o.p*100).toFixed(1).replace('.',',')+'%</title></circle>';}).join('')+'</svg>'; }
function svgLinePct(L){ if(!L.length) return uiEmpty('Belum ada data','');
  var n=L.length, step=Math.max(20,Math.min(56,500/n)), W=50+n*step, H=170, top=20, mn=Math.min.apply(null,L.map(function(g){return g.pct;}).concat([0.8]));
  mn=Math.floor(mn*10)/10; var y=function(p){return top+(1-(p-mn)/(1-mn||1))*H;}, x=function(i){return 44+i*step+step/2;}, o='';
  for(var g=0;g<=4;g++){ var gv=mn+(1-mn)*g/4, gy=y(gv); o+='<line class="ch-grid" x1="40" x2="'+W+'" y1="'+gy+'" y2="'+gy+'"/><text class="ch-ax" x="36" y="'+(gy+3)+'" text-anchor="end" font-size="9">'+Math.round(gv*100)+'%</text>'; }
  o+='<polyline class="ch-l1" points="'+L.map(function(g,i){return x(i).toFixed(1)+','+y(g.pct).toFixed(1);}).join(' ')+'" fill="none" stroke-width="2.2" stroke-linejoin="round"/>';
  L.forEach(function(g,i){ var cx=x(i).toFixed(1), cy=y(g.pct).toFixed(1), t=ppTone(g.pct);
    o+='<circle class="ch-dot ch-l'+t+'" cx="'+cx+'" cy="'+cy+'" r="4" stroke-width="2.5"><title>'+esc(g.gs)+': '+(g.pct*100).toFixed(1).replace('.',',')+'% ('+g.ok+'/'+g.act+' hari)</title></circle>'+
      '<text class="ch-t'+t+'" x="'+cx+'" y="'+(cy-9)+'" text-anchor="middle" font-size="9.5" font-weight="700">'+Math.round(g.pct*100)+'</text>'+
      '<text class="ch-lbl" x="'+cx+'" y="'+(top+H+14)+'" text-anchor="end" font-size="10" font-weight="600" transform="rotate(-45 '+cx+' '+(top+H+14)+')">'+esc(g.gs)+'</text>'; });
  return '<svg viewBox="0 0 '+W+' '+(H+top+46)+'" class="bars" preserveAspectRatio="xMinYMin meet">'+o+'</svg>'; }
/* series: [{name, cls ('ch-s1'..), vals}] ; the older {color:'#..'} still works for pages not yet moved to classes.
   opt.noLegend: the chart card draws the legend in its own header (chLegend). */
function chLegend(series){ return '<div class="lg">'+series.map(function(s){ return '<span><i'+(s.cls?' class="'+s.cls+'"':' style="background:'+s.color+'"')+'></i>'+esc(s.name)+'</span>'; }).join('')+'</div>'; }
function svgBars(labels,series,opt){
  var n=labels.length, gw=Math.max(18,Math.min(36,640/Math.max(n,1))), bw=(gw-6)/series.length, H=170, top=10;
  var mx=1; series.forEach(function(s){ s.vals.forEach(function(v){ if(v>mx) mx=v; }); });
  var nice=Math.pow(10,Math.floor(Math.log10(mx))); mx=Math.ceil(mx/nice)*nice;
  /* ruang angka kiri ikut panjang angka (dulu tetap 36, jadi 700.000 terpotong); label bawah dijarangkan kalau tidak muat */
  var ax=36; for(var q=0;q<=4;q++) ax=Math.max(ax,Math.ceil(n0(mx*q/4).length*5.8)+8);
  var lw=labels.reduce(function(a,l){ return Math.max(a,String(l).length); },0)*5.8+4, W=ax+4+n*gw+Math.max(0,Math.ceil((lw-gw)/2)), step=Math.max(1,Math.ceil(lw/gw));
  var y=function(v){ return top+H-(v/mx)*H; }, o='';
  for(var g=0;g<=4;g++){ var gv=mx*g/4, gy=y(gv); o+='<line class="ch-grid" x1="'+ax+'" x2="'+W+'" y1="'+gy+'" y2="'+gy+'"/><text class="ch-ax" x="'+(ax-4)+'" y="'+(gy+3)+'" text-anchor="end" font-size="9">'+n0(gv)+'</text>'; }
  labels.forEach(function(l,i){ var x0=ax+4+i*gw+3;
    series.forEach(function(s,si){ var v=s.vals[i]||0, h=(v/mx)*H; o+='<rect'+(s.cls?' class="'+s.cls+'"':'')+' x="'+(x0+si*bw)+'" y="'+(top+H-h)+'" width="'+(bw-1)+'" height="'+h+'" rx="2"'+(s.cls?'':' fill="'+s.color+'"')+'><title>'+esc(s.name)+' '+l+': '+n0(v)+'</title></rect>'; });
    if(i%step===0) o+='<text class="ch-ax" x="'+(x0+(gw-6)/2)+'" y="'+(top+H+13)+'" text-anchor="middle" font-size="9">'+l+'</text>'; });
  return (opt&&opt.noLegend?'':chLegend(series))+
    '<svg viewBox="0 0 '+W+' '+(H+top+20)+'" class="bars" preserveAspectRatio="xMinYMin meet">'+o+'</svg>'; }
function hBars(rows,fmt,colorFn){ // rows: [{l,v,max,sub}]; colorFn returns a class ('ch-s1'..) or, on older pages, a colour
  return '<div class="hb">'+rows.map(function(r){ var w=r.max?Math.max(0,Math.min(100,r.v/r.max*100)):0, c=colorFn?colorFn(r):'ch-s1', cls=/^ch-/.test(c);
    var fv=fmt(r), tip=String(r.l)+' : '+String(fv).replace(/<[^>]+>/g,'');
    return '<div class="hb-r" data-tip="'+esc(tip)+'"><span class="hb-l">'+esc(r.l)+'</span><span class="hb-t"><i'+(cls?' class="'+c+'"':'')+' style="width:'+w.toFixed(1)+'%'+(cls?'':';background:'+c)+'"></i></span><span class="hb-v">'+fv+'</span></div>'; }).join('')+'</div>'; }

/* ================== PHASE 3: SHARED PAGE BLOCKS ===========   Presentation only: every block arranges numbers the page already has.
   uiFilter: filter bar (callers pass their own ids, so the bind code stays the same).
   kpiU: KPI tile with unit. uiCC: chart card. uiGauge: tank gauge. uiAtt: "Perlu perhatian" (max 5).
   Table cards (.tc): secondary columns carry class "opt" and are hidden until "Kolom lengkap";
   the cells stay in the DOM so Export (exportCard) still writes every column. */
function keepOpen(k){ return k&&F.keep&&F.keep[k]?' open':''; }
document.addEventListener('toggle',function(e){ var d=e.target; if(d&&d.dataset&&d.dataset.keep){ F.keep=F.keep||{}; F.keep[d.dataset.keep]=d.open; } },true);
/* print: report tables folded in a <details data-pr-open> are printed open, then folded again (a closed <details> prints only its summary) */
window.addEventListener('beforeprint',function(){ document.querySelectorAll('details[data-pr-open]:not([open])').forEach(function(d){ d.setAttribute('data-pr-was',''); d.open=true; }); });
window.addEventListener('afterprint',function(){ document.querySelectorAll('details[data-pr-was]').forEach(function(d){ d.removeAttribute('data-pr-was'); d.open=false; }); });
function uiFilter(o){
  var mk=o.moreKey||'', more=o.more&&o.more.length?'<details class="fbar-more" data-keep="'+mk+'"'+(F.keep&&F.keep[mk]!==undefined?keepOpen(mk):(o.moreN?' open':''))+'><summary>Filter lainnya'+(o.moreN?' ('+o.moreN+' aktif)':'')+'</summary><div class="fbar-in">'+o.more.join('')+'</div></details>':'';
  return '<div class="card fbar rd-filter-card'+(o.cls?' '+o.cls:'')+'"><div class="rd-filter" role="group" aria-label="'+esc(o.aria||'Filter')+'">'+(o.presets||'')+(o.fields||[]).join('')+more+
    (o.tools?'<div class="fbar-tools">'+o.tools+'</div>':'')+'</div>'+(o.chips||'')+'<div class="rd-meta"'+(o.metaId?' id="'+o.metaId+'"':'')+'>'+(o.meta||'')+'</div></div>';
}
function uiFld(label,ctl,id){ return '<label class="rd-fld"'+(id?' id="'+id+'"':'')+'><span>'+label+'</span>'+ctl+'</label>'; }
function kpiU(l,v,unit,sub,tone,drill,title){
  return '<div class="kpi'+(tone?' '+tone:'')+(drill!=null?' rd-click':'')+'"'+(drill!=null?' role="button" tabindex="0" data-rd-drill="'+esc(drill)+'" aria-label="Lihat transaksi '+esc(l)+'"':'')+'>'+
    '<div class="l">'+l+'</div><div class="v">'+v+(unit?'<small class="u">'+unit+'</small>':'')+'</div><div class="s"'+(title?' title="'+esc(title)+'"':'')+'>'+(sub||'&nbsp;')+'</div></div>'; }
function uiCC(title,sub,legend,body,cls,foot){
  return '<div class="card cc'+(cls?' '+cls:'')+'"><div class="cc-h"><div><h3>'+title+'</h3>'+(sub?'<p class="sub">'+sub+'</p>':'')+'</div>'+(legend||'')+
    '<button type="button" class="cc-xp" title="Perbesar" aria-label="Perbesar grafik">⤢</button></div><div class="cc-b">'+body+'</div>'+(foot?'<p class="cc-f">'+foot+'</p>':'')+'</div>'; }
/* grafik interaktif: hover tampil angka, klik kartu melayang besar, tutup X / klik luar */
(function(){
  var tip=null;
  function showTip(txt,x,y){
    if(!tip){ tip=document.createElement('div'); tip.className='ch-tip'; document.body.appendChild(tip); }
    tip.textContent=txt; tip.style.display='block';
    var w=tip.offsetWidth;
    tip.style.left=Math.min(window.innerWidth-w-10,x+14)+'px';
    tip.style.top=Math.max(8,y-38)+'px';
  }
  function hideTip(){ if(tip) tip.style.display='none'; }
  document.addEventListener('mousemove',function(e){
    var t=e.target.closest?e.target.closest('svg rect,svg circle,svg path,[data-tip]'):null;
    var txt='';
    if(t){ if(t.dataset&&t.dataset.tip) txt=t.dataset.tip;
      else { var ti=t.querySelector?t.querySelector('title'):null; txt=ti?ti.textContent:''; } }
    if(txt) showTip(txt,e.clientX,e.clientY); else hideTip();
  });
  document.addEventListener('mouseleave',hideTip,true);
  document.addEventListener('click',function(e){
    var xp=e.target.closest?e.target.closest('.cc-xp'):null;
    var card=xp?xp.closest('.card.cc'):(e.target.closest?e.target.closest('.card.cc .cc-b svg,.card.cc .cc-b .hb'):null);
    if(!xp&&card) card=card.closest('.card.cc');
    if(!card) return;
    if(e.target.closest('select,button,a,input,label')) return;
    var title=(card.querySelector('h3')||{}).textContent||'Grafik';
    var body=card.querySelector('.cc-b');
    modal(title,'<div class="cc-big">'+(body?body.innerHTML:'')+'</div>','<span class="sp"></span><button class="btn" data-close>Tutup</button>');
    var md=$('#modalRoot .modal'); if(md) md.classList.add('m-lg');
  });
})();
function uiEmpty(t,hint,act){ return '<div class="empty"><b>'+t+'</b>'+(hint?'<span>'+hint+'</span>':'')+(act||'')+'</div>'; }
function tcOn(k){ return !!lsGet('fc.tc.'+k); }
function tcCls(k){ return tcOn(k)?' tc-full':''; }
function tcBtn(k){ var on=tcOn(k); return '<button type="button" class="btn ghost sm" data-tc-full="'+k+'" aria-pressed="'+on+'">'+(on?'Kolom ringkas':'Kolom lengkap')+'</button>'; }
/* round 3: mark columns (0-based) of a rendered table as .opt. A header/footer cell whose colspan mixes shown and
   optional columns is split into empty cells, so the shown ones still line up; tblAoa writes '' for both, so Export is
   the same. Rowspans are followed. Empty-state cells (td.empty) are left as they are. */
function tcOpt(t,cols){ if(!t) return t; var on={}, occ=[]; cols.forEach(function(c){ on[c]=1; });
  t.querySelectorAll('tr').forEach(function(tr,ri){ occ[ri]=occ[ri]||[]; var ci=0;
    Array.prototype.slice.call(tr.children).forEach(function(td){ while(occ[ri][ci]) ci++;
      var cs=td.colSpan||1, rs=td.rowSpan||1, c0=ci, g=[], i=c0;
      for(var r=0;r<rs;r++){ occ[ri+r]=occ[ri+r]||[]; for(var c=0;c<cs;c++) occ[ri+r][ci+c]=1; }
      ci+=cs; if(td.classList.contains('empty')) return;
      while(i<c0+cs){ var o=!!on[i], j=i; while(j<c0+cs&&!!on[j]===o) j++; g.push([o,j-i]); i=j; }
      if(g[0][0]) td.classList.add('opt'); if(g.length<2) return;
      td.colSpan=g[0][1]; var ref=td.nextSibling;
      g.slice(1).forEach(function(x){ var n=document.createElement(td.tagName); if(x[1]>1) n.colSpan=x[1]; if(rs>1) n.rowSpan=rs; if(x[0]) n.className='opt'; tr.insertBefore(n,ref); }); }); });
  return t; }
/* round 3: the head of a table card: title, a small caption, and tools (the Export button is added by addExports) */
function tcHead(title,sub,tools,subId){ return '<h3><span>'+title+'</span><span class="tools"><small class="mu"'+(subId?' id="'+subId+'"':'')+'>'+(sub||'')+'</small>'+(tools||'')+'</span></h3>'; }
function svgGauge(name,p,tone,label){
  var pc=p==null||!isFinite(p)?0:Math.max(0,Math.min(99.9,p)), a=Math.PI*(1-pc/100), x=100+80*Math.cos(a), y=95-80*Math.sin(a);
  return '<svg viewBox="0 0 200 106" class="gauge-s" role="img" aria-label="'+esc(name)+' '+esc(String(label||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim())+'"><path class="g-trk" d="M20 95 A80 80 0 0 1 180 95" fill="none" stroke-width="22" stroke-linecap="round"/>'+
    (pc>0?'<path class="g-val'+(tone?' '+tone:'')+'" d="M20 95 A80 80 0 0 1 '+x.toFixed(1)+' '+y.toFixed(1)+'" fill="none" stroke-width="22" stroke-linecap="round"/>':'')+'</svg>'; }
function uiGauge(o){ // {name, p (0..100 or null), label, tone '', 'warn', 'bad', chips, rows:[[dt,dd]], more}
  return '<div class="card gauge">'+svgGauge(o.name,o.p,o.tone,o.label)+'<div class="gv">'+o.label+'</div><div class="gn">'+esc(o.name)+'</div>'+
    (o.chips?'<div class="g-ch">'+o.chips+'</div>':'')+
    (o.rows&&o.rows.length?'<dl>'+o.rows.map(function(r){ return '<dt>'+r[0]+'</dt><dd>'+r[1]+'</dd>'; }).join('')+'</dl>':'')+(o.more||'')+'</div>'; }
/* items: {t:'bad'|'warn', d:date text, u:unit html, x:text html, go:page | btn:html, r:rank}; ordered by rank when given
   (lower first), otherwise bad before warn; at most max, the rest folded. The sort is stable, so equal ranks keep their order. */
function uiAtt(items,max){
  max=max||5; var rk=function(a){ return a.r!=null?a.r:a.t==='bad'?0:3; };
  var L=items.map(function(a,i){return {a:a,i:i};}).sort(function(x,y){ return rk(x.a)-rk(y.a)||x.i-y.i; }).map(function(x){return x.a;});
  if(!L.length) return uiEmpty('Tidak ada yang perlu perhatian','Tidak ada catatan pada periode ini.');
  var li=function(a){ var go=a.btn||(a.go&&modeOk(a.go)?'<button type="button" class="att-go" data-att-go="'+a.go+'">Buka ›</button>':'<span class="go"></span>');
    return '<li class="'+(a.t==='bad'?'bad':'warn')+'"><i class="dot"></i><span class="d">'+esc(a.d||'')+'</span><span class="ut">'+(a.u?'<b>'+a.u+'</b> ':'')+a.x+'</span>'+go+'</li>'; };
  return '<ul class="att">'+L.slice(0,max).map(li).join('')+'</ul>'+
    (L.length>max?'<details class="att-more"><summary>+'+(L.length-max)+' lainnya</summary><ul class="att">'+L.slice(max).map(li).join('')+'</ul></details>':''); }
function sdate(k){ if(!k) return ''; var b=['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des']; return Number(k.slice(8,10))+' '+b[Number(k.slice(5,7))-1]; }
document.addEventListener('click',function(e){
  var t=e.target, b=t&&t.closest&&t.closest('[data-tc-full]');
  if(b){ var c=b.closest('.tc'); if(!c) return; var on=!c.classList.contains('tc-full'), key=b.dataset.tcFull; lsSet('fc.tc.'+key,on);
    /* every card that shares the key follows (closing has one key for both shift cards), so screen and saved choice agree */
    document.querySelectorAll('[data-tc-full]').forEach(function(x){ if(x.dataset.tcFull!==key) return; var cc=x.closest('.tc'); if(cc) cc.classList.toggle('tc-full',on);
      x.setAttribute('aria-pressed',String(on)); x.textContent=on?'Kolom ringkas':'Kolom lengkap'; }); return; }
  var z=t&&t.closest&&t.closest('[data-zr]');
  if(z){ var m=z.closest('.mv-c'); if(!m) return; var sh=!m.classList.contains('show-zero'); m.classList.toggle('show-zero',sh); z.textContent=sh?(z.dataset.zrHide||'Sembunyikan storage tanpa gerakan'):z.dataset.zr; return; }
  var a=t&&t.closest&&t.closest('[data-att-go]'); if(a&&modeOk(a.dataset.attGo)) goPage(a.dataset.attGo);
});
document.addEventListener('keydown',function(e){ var a=e.target; if((e.key==='Enter'||e.key===' ')&&a&&a.dataset&&a.dataset.attGo&&a.tagName!=='BUTTON'&&modeOk(a.dataset.attGo)){ e.preventDefault(); goPage(a.dataset.attGo); } });

function ppData(){
  var k=rngK(), M=S.data.month, rows=[], T={s:0,a:0,trx:0,act:0,ok:0,uAct:0,uOk:0};
  for(var d=k[0]; d<=k[1]; d++){ var x=S.D[d]; if(!x) continue;
    var has=!!(x.s||x.a||x.trx), dev=x.s-x.a, pres=Math.round(dev)===0;
    rows.push({d:d,key:M+'-'+p2(d),s:x.s,a:x.a,dev:dev,trx:x.trx,us:x.us,ua:x.ua,inc:x.inc,has:has,pres:pres});
    T.s+=x.s; T.a+=x.a; T.trx+=x.trx; if(has){ T.act++; if(pres) T.ok++; } }
  S.U.forEach(function(u){ for(var d=k[0];d<=k[1];d++){ var v=u.days[d]; if(v&&(v[0]||v[1])){ T.uAct++; if(Math.round(v[0]-v[1])===0) T.uOk++; } } });
  var ft=S.F.filter(function(g){return !g.mt;}).map(function(g){ var s=0,a=0,act=0,ok=0;
    for(var d=k[0];d<=k[1];d++){ var v=g.days[d]; if(v&&(v[0]||v[1])){ s+=v[0]; a+=v[1]; act++; if(Math.round(v[0]-v[1])===0) ok++; } }
    return {gs:g.gs,s:s,a:a,act:act,ok:ok,pct:act?ok/act:0}; }).filter(function(g){return g.act;});
  var r=curRng(); return {rows:rows,T:T,ft:ft,from:r[0],to:r[1]};
}
function pgPP(){
  var el=$('#page'); el.onclick=null;
  if(!S.data||!S.D){ el.innerHTML='<div class="empty">Memuat data presisi…</div>'; return; }
  var D=ppData(), T=D.T, pu=T.uAct?T.uOk/T.uAct:0;
  var lastAct=0; D.rows.forEach(function(r,i){ if(r.has) lastAct=i; }); var CR=D.rows.slice(0,lastAct+1), labels=CR.map(function(r){return String(r.d);});
  // unit selisih di rentang
  var k=rngK(), US=[]; S.U.forEach(function(u){ var s=0,a=0,dd=0; for(var d=k[0];d<=k[1];d++){ var v=u.days[d]; if(v){ s+=v[0]; a+=v[1]; if(Math.round(v[0]-v[1])) dd++; } } if(dd) US.push({c:u.c,j:u.j,o:u.o,dev:s-a,dd:dd}); });
  US.sort(function(a,b){return Math.abs(b.dev)-Math.abs(a.dev)||b.dd-a.dd;});
  var trend=D.rows.filter(function(r){return r.has;}).map(function(r){ var act=0,ok=0; S.U.forEach(function(u){ var v=u.days[r.d]; if(v&&(v[0]||v[1])){act++; if(Math.round(v[0]-v[1])===0) ok++;} }); return {d:r.d,p:act?ok/act:1}; });
  el.innerHTML=pageH('Presisi pengeluaran SS6 vs SAP (unit)','',baSelHtml()+rngTool('pp')+'<button type="button" class="btn acc" id="ppXls" title="Satu file: SUMMARY, DETAIL SS6, DETAIL SAP">⬇ Export Excel</button><button class="btn" id="ppBa">🖨 Cetak BA</button>')+
    '<div class="pp-top"><div class="card pp-dn">'+svgDonut(pu,'UNIT PRESISI')+'<div class="pp-dn-t"><b>Presisi MTD</b>'+svgSpark(trend)+'<span class="sp-l">tren harian</span></div></div>'+
      '<div class="kpis pp-k">'+kpi('Total SS6',n0(T.s),'liter')+kpi('Total SAP',n0(T.a),'liter · '+pct(T.a,T.s)+' dari SS6')+kpi('GAP',n0(T.s-T.a),'SS6 − SAP',Math.round(T.s-T.a)?'bad':'ok')+kpi('Hari presisi',T.ok+' / '+T.act,'hari ada transaksi',T.ok===T.act?'ok':'bad')+kpi('Transaksi SS6',n0(T.trx),'total transaksi')+kpi('Unit selisih',n0(US.length)+' unit',US.length?'perlu dicek SS6 / SAP':'semua unit presisi',US.length?'bad':'ok')+'</div></div>'+
    '<div class="pp-g2"><div class="card pp-rep" data-noxp><h3>Report harian</h3><div class="tbl-wrap"><table class="dense"><thead><tr><th>No</th><th>Tanggal</th><th>SS6</th><th>SAP</th><th>Dev</th><th>Status</th></tr></thead><tbody>'+
        D.rows.map(function(r,i){ return '<tr'+(r.has?'':' class="off"')+'><td class="c">'+(i+1)+'</td><td>'+fdate(r.key)+'</td><td class="r num">'+n0(r.s)+'</td><td class="r num">'+n0(r.a)+'</td><td class="r">'+(r.pres?'<span class="mu">-</span>':dev(r.dev))+'</td><td class="c">'+(!r.has?chip('-','mute'):r.pres?chip('PRESISI','ok'):chip('TIDAK PRESISI','bad'))+'</td></tr>'; }).join('')+
        '</tbody><tfoot><tr><td colspan="2">TOTAL</td><td class="r num">'+n0(T.s)+'</td><td class="r num">'+n0(T.a)+'</td><td class="r">'+dev(T.s-T.a)+'</td><td class="c">'+T.ok+' / '+T.act+'</td></tr></tfoot></table></div></div>'+
      '<div class="pp-col"><div class="card"><h3>Unit input SS6 vs SAP per hari</h3><div class="pp-ch">'+svgBars(labels,[{name:'Unit SS6',cls:'ch-s1',vals:CR.map(function(r){return r.us;})},{name:'Unit SAP',cls:'ch-s2',vals:CR.map(function(r){return r.ua;})}])+'</div></div>'+
      '<div class="card pp-us"><h3>Unit paling banyak selisih</h3><div class="tbl-wrap u-h236"><table class="dense"><thead><tr><th>Unit</th><th>Jenis</th><th>Owner</th><th>Hari selisih</th><th>Selisih (L)</th></tr></thead><tbody>'+
        (US.slice(0,15).map(function(u){return '<tr><td><b>'+esc(u.c)+'</b></td><td>'+esc(u.j||'-')+'</td><td>'+esc(u.o||'-')+'</td><td class="c">'+u.dd+'</td><td class="r">'+dev(u.dev)+'</td></tr>';}).join('')||'<tr><td colspan="5" class="empty">Semua unit presisi 👍</td></tr>')+
        '</tbody></table></div></div></div></div>'+
    '<div class="pp-g2"><div class="card"><h3>Presisi per FT <span class="hint u-fw5">% hari SS6 = SAP</span></h3><div class="pp-ch">'+
        svgLinePct(D.ft.slice().sort(function(a,b){return String(a.gs).localeCompare(String(b.gs),'id',{numeric:true});}))+'</div></div>'+
      '<div class="card"><h3><span>Total input SS6 per FT</span><span class="tools"><select id="ppSort">'+opt([['d','Terbanyak'],['a','Tersedikit']],F.ppSort||'d')+'</select><select id="ppTop">'+opt([['10','Top 10'],['20','Top 20'],['0','Semua']],F.ppTop||'10')+'</select></span></h3><div class="pp-ch" id="ppVol"></div></div></div>';
  var drawVol=function(){ var L=D.ft.slice().sort(function(a,b){return F.ppSort==='a'?a.s-b.s:b.s-a.s;}), n=+(F.ppTop||10); if(n) L=L.slice(0,n);
    var mx=Math.max.apply(null,D.ft.map(function(g){return g.s;}).concat([1]));
    $('#ppVol').innerHTML=hBars(L.map(function(g){return {l:g.gs,v:g.s,max:mx,g:g};}),function(r){return n0(r.v)+' L';}); };
  $('#ppSort').onchange=function(){F.ppSort=this.value; drawVol();}; $('#ppTop').onchange=function(){F.ppTop=this.value; drawVol();};
  drawVol(); bindRng('pp',pgPP); baSelBind();
  $('#ppBa').onclick=function(){ baDialog(D); };
  $('#ppXls').onclick=txXlsPP;
}

/* ---------- QR tanda tangan RKB FUEL + Form Refueling saja ----------
   Tiap penanda tangan QR sendiri, logo di tengah, klik/scan -> /verifikasi/<token> (Dokumen SAH). */
function sigNameStyle(name,base,fit){ var n=String(name||'').trim().length, f=n>fit?Math.max(6.5,base*fit/n):base;
  return 'white-space:nowrap;font-size:'+f.toFixed(1)+'px'; }   // nama tanda tangan satu baris: panjang -> font mengecil, tidak turun baris
function ttdQrHtml(url,px){
  try{ var q=qrcode(0,'H'); q.addData(url); q.make();
    var svg=q.createSvgTag({cellSize:4,margin:8,scalable:true});
    return '<a href="'+url+'" target="_blank" rel="noopener" title="Verifikasi tanda tangan" style="position:relative;display:inline-block;width:'+px+'px;height:'+px+'px;background:#fff;line-height:0;vertical-align:middle">'+
      svg.replace('<svg ','<svg width="100%" height="100%" ')+
      '<img src="/img/qr-logo.svg" alt="" style="position:absolute;left:50%;top:50%;width:24%;transform:translate(-50%,-50%);background:#fff;padding:2px;border-radius:3px"/></a>';
  }catch(e){ return '<span style="display:inline-block;color:#b91c1c;font-size:11px;font-weight:700">QR gagal: '+esc(e.message||e)+'</span>'; }
}
function ttdQrs(list,px){
  list=(list||[]).filter(function(x){ return x&&x.nama&&String(x.nama).trim(); });
  return Promise.all(list.map(function(x){
    return run('apiTtdQr',S.token,x).then(function(v){ return ttdQrHtml(location.origin+'/verifikasi/'+v.token,px||84); }).catch(function(e){ return '<span style="display:inline-block;color:#b91c1c;font-size:11px;font-weight:700">QR gagal: '+esc(e.message||e)+'</span>'; });
  })).then(function(a){ var m={}; list.forEach(function(x,i){ m[x.kunci]=a[i]; }); return m; });
}
function ttdRowHtml(list,qr){
  return '<div style="display:flex;gap:18px;flex-wrap:wrap;margin-top:14px">'+list.filter(function(x){return x.nama;}).map(function(x){
    return '<div style="text-align:center;font-size:12px">'+(qr[x.kunci]||'')+'<div><b>'+esc(x.nama)+'</b></div><div style="color:var(--muted)">'+esc(x.jabatan||'')+'</div></div>';
  }).join('')+'</div>';
}

/* Edit Kata-Kata BA: wording per jenis disimpan server di settings BA_WORDING_V1.
   Default di bawah adalah wording live sekarang; tanpa edit, hasil cetak tidak berubah.
   Token {hari} {tanggal} {dari} {sampai} {bulan} {kategori} {total} {transaksi}
   diganti nilai dokumen saat BA dibuat/dicetak. Angka/kolom/nomor/QR tidak disentuh. */
var BA_WORDING_DEF={
 'stock-opname':{label:'Berita Acara Stock Opname',judul:'BERITA ACARA STOCK OPNAME',perihal:'STOCK OPNAME FUEL · {dari} – {sampai}',intro:'Pada hari {hari}, {tanggal} telah dilaksanakan Stock Opname biosolar maintank dan fuel truck periode tanggal {dari} sampai tanggal {sampai}, dengan rincian sebagai berikut :',penutup:'Demikian Berita Acara ini dibuat untuk dapat dipergunakan sebagaimana mestinya.',sg:[['Dibuat oleh','Admin Fuel'],['Diketahui oleh (GL)','Group Leader Fuel'],['Disetujui oleh (Sect. Head)','Act. Sect. Head SCM-Fuel']]},
 'stock-opname-monthly':{label:'Monthly Stock Opname Fuel BIB',judul:'BERITA ACARA STOCK OPNAME MAIN TANK & FUEL TRUCK',perihal:'MONTHLY STOCK OPNAME FUEL BIB · {bulan}',intro:'Pada hari {hari}, {tanggal} telah dilaksanakan Stock Opname biosolar maintank FS10 sampai FS15 serta fuel truck untuk stock akhir tanggal {sampai}, dengan rincian sebagai berikut :',penutup:'Demikian Berita Acara ini dibuat untuk dapat dipergunakan sebagaimana mestinya.',sg:[['Dibuat oleh','Admin Fuel'],['Diketahui oleh (GL)','Group Leader Fuel'],['Disetujui oleh (Sect. Head)','Act. Sect. Head SCM-Fuel']]},
 'rencana':{label:'Monthly Rencana dan Realisasi Fuel',judul:'BERITA ACARA MONTHLY RENCANA DAN REALISASI FUEL',perihal:'MONTHLY RENCANA DAN REALISASI FUEL · {bulan}',intro:'Pada hari {hari}, {tanggal} telah dilakukan rekapitulasi rencana dan realisasi fuel bulan {bulan}. Total diterima adalah total solar yang diterima sebesar {diterima} liter, dipakai {dipakai} liter dengan biaya {biaya} dari kolom Amount in LC data SAP, dengan rincian sebagai berikut :',penutup:'Demikian Berita Acara ini dibuat untuk dapat dipergunakan sebagaimana mestinya.',sg:[['Dibuat oleh','Admin Fuel'],['Diketahui oleh (GL)','Group Leader Fuel'],['Disetujui oleh (Sect. Head)','Act. Sect. Head SCM-Fuel']]},
 'backcharge-asi':{label:'Backcharge BIB · ASI',judul:'BERITA ACARA PENGISIAN FUEL UNIT PT. BORNEO INDOBARA — ASI',perihal:'BACKCHARGE FUEL UNIT ASI (SARANA ASI + AUGER)',intro:'Pada hari {hari}, {tanggal} telah dilakukan rekapitulasi pengisian fuel unit PT. Borneo Indobara kategori ASI periode tanggal {dari} sampai tanggal {sampai} sebanyak {transaksi} transaksi dengan total {total} liter. Berita Acara ini satu dokumen untuk kategori ASI; rincian dibedakan per kategori unit dan dipisah per halaman, dengan ringkasan sebagai berikut :',penutup:'Demikian Berita Acara ini dibuat untuk dapat dipergunakan sebagaimana mestinya.',sg:[['Dibuat oleh','Admin Fuel'],['Diketahui oleh (GL)','Group Leader Fuel'],['Disetujui oleh (Sect. Head)','Act. Sect. Head SCM-Fuel']]},
 'backcharge-bib':{label:'Backcharge BIB · BIB',judul:'BERITA ACARA PENGISIAN FUEL UNIT PT. BORNEO INDOBARA — BIB',perihal:'BACKCHARGE FUEL UNIT BIB (GA / SARANA)',intro:'Pada hari {hari}, {tanggal} telah dilakukan rekapitulasi pengisian fuel unit PT. Borneo Indobara kategori BIB periode tanggal {dari} sampai tanggal {sampai} sebanyak {transaksi} transaksi dengan total {total} liter. Berita Acara ini satu dokumen untuk kategori BIB; rincian dibedakan per kategori unit dan dipisah per halaman, dengan ringkasan sebagai berikut :',penutup:'Demikian Berita Acara ini dibuat untuk dapat dipergunakan sebagaimana mestinya.',sg:[['Dibuat oleh','Admin Fuel'],['Diketahui oleh (GL)','Group Leader Fuel'],['Disetujui oleh (Sect. Head)','Act. Sect. Head SCM-Fuel']]},
 'backcharge-enviro':{label:'Backcharge BIB · ENVIRO',judul:'BERITA ACARA PENGISIAN FUEL UNIT PT. BORNEO INDOBARA — ENVIRO',perihal:'BACKCHARGE FUEL UNIT ENVIRO (TERMASUK POMPA HBSM)',intro:'Pada hari {hari}, {tanggal} telah dilakukan rekapitulasi pengisian fuel unit PT. Borneo Indobara kategori ENVIRO periode tanggal {dari} sampai tanggal {sampai} sebanyak {transaksi} transaksi dengan total {total} liter. Berita Acara ini satu dokumen untuk kategori ENVIRO; rincian dibedakan per kategori unit dan dipisah per halaman, dengan ringkasan sebagai berikut :',penutup:'Demikian Berita Acara ini dibuat untuk dapat dipergunakan sebagaimana mestinya.',sg:[['Dibuat oleh','Admin Fuel'],['Diketahui oleh (GL)','Group Leader Fuel'],['Disetujui oleh (Sect. Head)','Act. Sect. Head SCM-Fuel']]},
 'sarana':{label:'Monitoring Sarana',judul:'BERITA ACARA UNIT SARANA',perihal:'REKONSIL REFUELING UNIT SUPPORT',intro:'Pada hari {hari}, {tanggal} shift-0{shift} telah dilakukan pemeriksaan inputan SS6 dan SAP dan dinyatakan bahwa report dari tanggal {dari} sampai tanggal {sampai} data telah sesuai rincian sebagai berikut :',penutup:'Demikian Berita Acara ini dibuat, mohon untuk dapat diperbaiki sebagaimana mestinya.',sg:[['Dibuat oleh','Admin Fuel'],['Diketahui oleh (GL)','Group Leader Fuel'],['Disetujui oleh (Sect. Head)','Act. Sect. Head SCM-Fuel']]},
 'backcharger':{label:'Monthly Unit Backcharger',judul:'BERITA ACARA REKONSIL UNIT',perihal:'REKONSIL REFUELING UNIT',intro:'Pada hari {hari}, {tanggal} shift-0{shift} telah dilakukan pemeriksaan inputan SS6 dan SAP dan dinyatakan bahwa report dari tanggal {dari} sampai tanggal {sampai} data telah sesuai rincian sebagai berikut :',penutup:'Demikian Berita Acara ini dibuat, mohon untuk dapat diperbaiki sebagaimana mestinya.',sg:[['Dibuat oleh','Admin Fuel'],['Diketahui oleh (GL)','Group Leader Fuel'],['Disetujui oleh (Sect. Head)','Act. Sect. Head SCM-Fuel']]},
 'presisi-unit':{label:'Presisi Unit',judul:'BERITA ACARA',perihal:'Presisi Penginputan SS6 SAP',intro:'Pada hari {hari}, {tanggal} shift-0{shift} telah dilakukan pemeriksaan inputan SS6 dan SAP dan dinyatakan bahwa report dari tanggal {dari} sampai tanggal {sampai} data telah sesuai dengan rincian sebagai berikut :',penutup:'Demikian Berita Acara ini dibuat, mohon untuk dapat diperbaiki sebagaimana mestinya.',sg:[['Dibuat oleh','Admin Fuel'],['Diketahui oleh','Group Leader Fuel'],['Disetujui oleh','Act. Sect. Head SCM-Fuel']]},
 'presisi-flowmeter':{label:'Presisi Flowmeter',judul:'BERITA ACARA PRESISI FLOWMETER',perihal:'PRESISI FLOWMETER FUEL TRUCK',intro:'Pada hari {hari}, {tanggal} shift-0{shift} telah dilakukan pemeriksaan flowmeter fuel truck terhadap inputan SS6 dan SAP periode tanggal {dari} sampai tanggal {sampai} dengan rincian sebagai berikut :',penutup:'Demikian Berita Acara ini dibuat untuk dapat dipergunakan sebagaimana mestinya.',sg:[['Dibuat oleh','Admin Fuel'],['Diketahui oleh (GL)','Group Leader Fuel'],['Disetujui oleh (Sect. Head)','Act. Sect. Head SCM-Fuel']]},
 'she-rekap':{label:'SHE 22B Rekap Qty',judul:'BERITA ACARA SHE 22B REKAP QTY',perihal:'SHE 22B REKAP QTY · {bulan}',intro:'Pada hari {hari}, {tanggal} telah dilakukan rekapitulasi qty fuel SHE 22B bulan {bulan} berdasarkan refuelling SS6 DA03, penerimaan PO dari GR SAP FS11 sampai FS15, dan penerimaan Non PO dari SAP movement 202, dengan rincian sebagai berikut :',penutup:'Demikian Berita Acara ini dibuat untuk dapat dipergunakan sebagaimana mestinya.',sg:[['Dibuat oleh','Admin Fuel'],['Diketahui oleh (GL)','Group Leader Fuel'],['Disetujui oleh (Sect. Head)','Act. Sect. Head SCM-Fuel']]},
 'she-takeout':{label:'SHE 22B Unit Take Out',judul:'BERITA ACARA SHE 22B UNIT TAKE OUT',perihal:'SHE 22B UNIT TAKE OUT · {bulan}',intro:'Pada hari {hari}, {tanggal} telah dilakukan pendataan unit take out SHE 22B bulan {bulan} yang dikeluarkan dari perhitungan, dengan rincian sebagai berikut :',penutup:'Demikian Berita Acara ini dibuat untuk dapat dipergunakan sebagaimana mestinya.',sg:[['Dibuat oleh','Admin Fuel'],['Diketahui oleh (GL)','Group Leader Fuel'],['Disetujui oleh (Sect. Head)','Act. Sect. Head SCM-Fuel']]},
 'she-dihitung':{label:'SHE 22B Unit Dihitung',judul:'BERITA ACARA SHE 22B UNIT DIHITUNG',perihal:'SHE 22B UNIT DIHITUNG · {bulan}',intro:'Pada hari {hari}, {tanggal} telah dilakukan pendataan unit dihitung SHE 22B bulan {bulan} yang masuk perhitungan, dengan rincian sebagai berikut :',penutup:'Demikian Berita Acara ini dibuat untuk dapat dipergunakan sebagaimana mestinya.',sg:[['Dibuat oleh','Admin Fuel'],['Diketahui oleh (GL)','Group Leader Fuel'],['Disetujui oleh (Sect. Head)','Act. Sect. Head SCM-Fuel']]},
 'bast':{label:'BAST PO Kapal',judul:'LAPORAN PENERIMAAN SOLAR',perihal:'BAST PO KAPAL',intro:'',penutup:'',sg:[['Diperiksa','GL FUEL'],['Dibuat Oleh','ADMIN FUEL'],['Mengetahui','Supplier'],['Mengetahui','DEPT. HEAD SCM']],lockName:1},
 'form-refueling':{label:'Form Refueling',judul:'REKAPITULASI PENGELUARAN SOLAR',perihal:'FORM REFUELING',intro:'',penutup:'',sg:[['Diserahkan Oleh','Fuelman'],['Dicek Oleh','Admin Fuel']],lockName:1},
 'rekapan-transfer':{label:'Rekapan Transfer',judul:'BERITA ACARA TRANSFER STOCK',perihal:'REKAPAN TRANSFER',intro:'Pada tanggal {tanggal} Shift {shift} telah dilakukan transfer stock antar tangki dengan rincian sebagai berikut:',penutup:'',sg:[['Dibuat oleh','Admin Fuel'],['Diperiksa / Approve','Group Leader Fuel']],lockName:1},
 'penerimaan':{label:'BA Penerimaan',judul:'BERITA ACARA PENERIMAAN BBM',perihal:'Berita Acara Penerimaan BBM',intro:'Pada hari {hari}, tanggal {tanggal}, shift {shift}, telah dilakukan penerimaan BBM solar dengan rincian sebagai berikut:',penutup:'Demikian berita acara penerimaan ini dibuat dengan sebenarnya untuk dipergunakan sebagaimana mestinya.',sg:[['Diserahkan Oleh','Driver'],['Diterima Oleh','Fuelman'],['Disaksikan Oleh','Security'],['Diketahui Oleh','Group Leader']],lockName:1},
 'limbah':{label:'BA Limbah',judul:'BERITA ACARA PEMBUANGAN LIMBAH BIOSOLAR',perihal:'Berita Acara Pembuangan Limbah Biosolar',intro:'Pada Hari {hari}, {tanggal} Shift {shift} telah dilakukan pembuangan limbah solar sebanyak {total} liter ke TPS Limbah B3. Limbah solar tersebut merupakan solar kotor tanpa tercampur air dan sludge yang dihasilkan dari kegiatan pembersihan tangki-tangki fuel truck.',penutup:'Demikian Berita Acara ini dibuat dengan sebenar-benarnya.',sg:[['Diterima Oleh','Petugas TPS B3'],['Diperiksa Oleh','Security PPA'],['Diperiksa Oleh','Group Leader Fuel'],['Dibuat Oleh','Admin Fuel'],['Mengetahui','Act. Sec. Head SCM-Fuel']],lockName:1},
 'rkb':{label:'RKB',judul:'RENCANA KEBUTUHAN BARANG',perihal:'RKB FUEL',intro:'',penutup:'',sg:[['Dibuat oleh','Admin'],['Diperiksa oleh','Fuel Group Leader'],['Diketahui','SCM-Fuel Dept Head'],['Di Proses','Purchasing']],lockName:1},
 'nonpo':{label:'BA Non-PO',judul:'BERITA ACARA NON-PO',perihal:'BA NON-PO',intro:'',penutup:'',sg:[['Dibuat oleh',''],['Diketahui GL Fuel','']],lockName:1},
 'kelengkapan':{label:'Kelengkapan FT',judul:'KELENGKAPAN FUEL TRUCK',perihal:'KELENGKAPAN FT',intro:'',penutup:'',sg:[['Operator','Operator'],['Admin DONE CHECK','Admin Fuel'],['GL APPROVE','GL Fuel']],lockName:1}
};
function baWordingLoad(force){
  if(F.baWording&&!force) return Promise.resolve(F.baWording);
  if(F.baWordingP&&!force) return F.baWordingP;
  F.baWordingP=runC('apiBaWording',S.token).then(function(r){ F.baWording=(r&&r.wording)||{}; F.baWordingP=null; return F.baWording; })
    .catch(function(){ F.baWording=F.baWording||{}; F.baWordingP=null; return F.baWording; });
  return F.baWordingP;
}
function baWordingGet(type){ return (F.baWording&&F.baWording[type])||null; }
function baWordingCtx(doc,extra){
  var now=new Date(), d=doc||{}, from=d.from||'', to=d.to||'';
  var ctx={hari:BA_HARI[now.getDay()],tanggal:baTgl(now),shift:(now.getHours()>=6&&now.getHours()<18)?1:2,
    dari:from?baKey(from,'-'):'',sampai:to?baKey(to,'-'):'',bulan:from?from.slice(0,7):'',kategori:d.kat||'',total:'',transaksi:'',diterima:'',dipakai:'',biaya:''};
  return Object.assign(ctx,extra||{});
}
function baWordingText(text,ctx){
  return String(text==null?'':text).replace(/\{(\w+)\}/g,function(m,k){ return ctx&&ctx[k]!=null?String(ctx[k]):m; });
}
function baWordingSg(type,fallback){
  var w=baWordingGet(type), def=BA_WORDING_DEF[type];
  if(!w||!Array.isArray(w.sg)||!w.sg.length) return fallback;
  return def.sg.map(function(d,i){ var x=w.sg[i]||[]; return [x[0]||((fallback||[])[i]||[])[0]||'',x[1]!=null&&x[1]!==''?x[1]:((fallback||[])[i]||[])[1]||d[1]]; });
}
function baWordingApplyDoc(type,doc,extra){
  if(!doc||!BA_WORDING_DEF[type]) return doc;
  doc.wordingType=type;
  var w=baWordingGet(type); if(!w) return doc;
  var ctx=baWordingCtx(doc,extra);
  if(w.judul) doc.judul=baWordingText(w.judul,ctx);
  if(w.perihal) doc.perihal=baWordingText(w.perihal,ctx);
  if(w.intro) doc.intro=baWordingText(w.intro,ctx);
  if(w.penutup) doc.penutup=baWordingText(w.penutup,ctx);
  if(doc.sg) doc.sg=baWordingSg(type,doc.sg);
  return doc;
}
function baWordingCustom(type,ctx){
  var w=baWordingGet(type); if(!w) return null;
  ctx=Object.assign(baWordingCtx({}),ctx||{});
  return {judul:w.judul?baWordingText(w.judul,ctx):'',perihal:w.perihal?baWordingText(w.perihal,ctx):'',
    intro:w.intro?baWordingText(w.intro,ctx):'',penutup:w.penutup?baWordingText(w.penutup,ctx):'',
    job:function(i,def){ return w.sg&&w.sg[i]&&w.sg[i][1]?w.sg[i][1]:def; }};
}
function baWordingTypePage(){
  var p=S.page;
  if(p==='tp-stock-opname') return 'stock-opname';
  if(p==='tp-8') return 'stock-opname-monthly';
  if(p==='tp-11') return 'rencana';
  if(p==='tp-backcharge') return 'backcharge-'+String((typeof BC!=='undefined'&&BC.kat)||'bib').toLowerCase();
  if(p==='tp-29') return 'sarana';
  if(p==='tp-9') return 'backcharger';
  if(p==='tp-1') return 'presisi-unit';
  if(p==='tp-4') return 'presisi-flowmeter';
  if(p==='tp-she22b-rekap') return 'she-rekap';
  if(p==='tp-she22b-takeout') return 'she-takeout';
  if(p==='tp-she22b-dihitung') return 'she-dihitung';
  if(p==='tp-bast') return 'bast';
  if(p==='tp-rekapan') return 'form-refueling';
  return 'stock-opname';
}
function baWordingBtn(type){
  if(!S.user||S.mode!=='GENERAL'||['ADMIN','SCM','GL'].indexOf(String(S.user.role||'').toUpperCase())<0) return '';
  return '<button type="button" class="btn" onclick="baWordingEdit(\''+(type||baWordingTypePage())+'\')">Edit Kata-Kata</button>';
}
function baWordingEdit(type){
  type=BA_WORDING_DEF[type]?type:baWordingTypePage();
  baWordingLoad().then(function(){
    var resetPending=false;
    var draw=function(t){
      var def=BA_WORDING_DEF[t], w=resetPending?null:baWordingGet(t);
      var baseSg=lsGet('baSig')||[[S.user.name,'Admin Fuel'],['Ahmad Zaenal Muntaha','Group Leader Fuel'],['Bayu Setiawan','Act. Sect. Head SCM-Fuel']];
      var sg=def.sg.map(function(d,i){ var x=w&&w.sg&&w.sg[i];
        return [x?x[0]||'':(def.lockName?'':(baseSg[i]||[])[0]||''),x&&x[1]!=null&&x[1]!==''?x[1]:d[1]]; });
      modal('EDIT KATA-KATA BA',
        '<div class="tf"><div class="field"><label for="bwType">Jenis BA</label><select id="bwType">'+Object.keys(BA_WORDING_DEF).map(function(k){
          return '<option value="'+k+'"'+(k===t?' selected':'')+'>'+esc(BA_WORDING_DEF[k].label)+'</option>'; }).join('')+'</select></div>'+
        '<div class="hint">Disimpan per jenis BA di server. Dipakai pada pembuatan/cetak berikutnya. Angka, kolom, urutan, total, nomor, tanggal, kategori, QR, dan transaksi tidak berubah. Token yang bisa dipakai: {hari} {tanggal} {dari} {sampai} {bulan} {kategori} {total} {transaksi} {shift}.</div>'+
        fldH('bwJudul','Judul',w&&w.judul?w.judul:def.judul)+fldH('bwPerihal','Perihal',w&&w.perihal?w.perihal:def.perihal)+
        '<div class="field mt"><label for="bwIntro">Paragraf pembuka</label><textarea id="bwIntro" rows="4">'+esc(w&&w.intro?w.intro:def.intro)+'</textarea></div>'+
        '<div class="field mt"><label for="bwPenutup">Paragraf penutup</label><textarea id="bwPenutup" rows="2">'+esc(w&&w.penutup?w.penutup:def.penutup)+'</textarea></div>'+
        '<div class="tf-sec"><div class="tf-lb">Penandatangan</div>'+def.sg.map(function(d,i){
          return '<div class="tf-g2 u-mb10">'+fldH('bwN'+i,d[0]+' — nama',sg[i][0],def.lockName?{ph:'mengikuti dokumen / QR'}:{})+fldH('bwJ'+i,'Jabatan',sg[i][1])+'</div>'; }).join('')+
        (def.lockName?'<div class="hint">Nama penandatangan mengikuti dokumen dan QR aslinya, tidak diganti dari sini. Jabatan bisa diubah.</div>':'')+'</div></div>',
        '<button type="button" class="btn ghost" id="bwReset">Reset Default</button><span class="sp"></span><button type="button" class="btn ghost" data-close>Batal</button><button type="button" class="btn" id="bwSave">Simpan</button>');
      $('#modalRoot .modal').classList.add('m-lg');
      if(def.lockName) def.sg.forEach(function(d,i){ var n=$('#bwN'+i); if(n) n.disabled=true; });
      $('#bwType').onchange=function(){ resetPending=false; draw(this.value); };
      $('#bwReset').onclick=function(){ resetPending=true; draw(t); toast('Kata-kata default ditampilkan. Klik Simpan untuk menerapkan reset, atau Batal untuk membatalkan.'); };
      $('#bwSave').onclick=function(){
        var b=this; b.disabled=true;
        var value={judul:$('#bwJudul').value.trim(),perihal:$('#bwPerihal').value.trim(),intro:$('#bwIntro').value.trim(),penutup:$('#bwPenutup').value.trim(),
          sg:def.sg.map(function(d,i){ return [def.lockName?'':$('#bwN'+i).value.trim(),$('#bwJ'+i).value.trim()]; })};
        run('apiBaWordingSave',S.token,t,value,resetPending).then(function(r){
          F.baWording=(r&&r.wording)||{}; closeModal(); toast(resetPending?'Kata-kata '+def.label+' kembali ke default':'Kata-kata '+def.label+' tersimpan');
        }).catch(function(e){ b.disabled=false; fail(e); });
      };
    };
    draw(type);
  });
}

/* ---------- Cetak Berita Acara ---------- */
var BA_ROMAN=['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'];
var BA_HARI=['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
var BA_BLN=['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
function baTgl(d){ return p2(d.getDate())+' '+BA_BLN[d.getMonth()]+' '+d.getFullYear(); }
function baKey(k,sep){ return k.slice(8,10)+sep+k.slice(5,7)+sep+k.slice(0,4); }
function baDialog(D){
  var sig=lsGet('baSig')||[['Aris Sugiyanto','Admin Fuel'],['Ahmad Zaenal Muntaha','Group Leader Fuel'],['Bayu Setiawan','Act. Sect. Head SCM-Fuel']];
  var lab=['Dibuat oleh','Diketahui oleh','Disetujui oleh'];
  modal('CETAK BERITA ACARA',
    '<div class="tf"><div class="tk-info"><span>Presisi Penginputan SS6 SAP</span><span>'+fdate(D.from)+' – '+fdate(D.to)+'</span><span>'+D.rows.filter(function(r){return r.has;}).length+' hari</span></div>'+
    '<div class="tf-sec"><div class="tf-lb">Penandatangan</div>'+lab.map(function(l,i){return '<div class="tf-g2 u-mb10">'+fldH('baN'+i,l,sig[i][0])+fldH('baJ'+i,'Jabatan',sig[i][1])+'</div>';}).join('')+'</div>'+
    '<div class="hint">Nomor BA otomatis. Untuk PDF pilih printer “Save as PDF”.</div></div>',
    '<button class="btn ghost" data-close>Batal</button><span class="sp"></span><button class="btn" id="baGo">🖨 Cetak / PDF</button>');
  $('#modalRoot .modal').classList.add('m-sm');
  $('#baGo').onclick=function(){
    var sg=[0,1,2].map(function(i){return [$('#baN'+i).value.trim(),$('#baJ'+i).value.trim()];}); lsSet('baSig',sg);
    var w=window.open('','_blank'); if(!w){ toast('Pop-up diblokir browser. Izinkan pop-up untuk situs ini.',6000); return; }
    w.document.write('<p style="font-family:Arial;padding:40px;color:#555">Menyiapkan Berita Acara…</p>');
    run('apiBaNomor',S.token,'PRESISI_UNIT',D.from,D.to).then(function(r){
      w.document.open(); w.document.write(baHtml(D,r.n,sg)); w.document.close(); closeModal();
      baPrintWin(w);
    }).catch(function(e){ w.close(); fail(e); });
  };
}
function baHtml(D,n,sg){
  var now=new Date(), sh=(now.getHours()>=6&&now.getHours()<18)?1:2, T=D.T, list=D.rows.filter(function(r){return r.has;}), bad=list.filter(function(r){return !r.pres;}).length;
  var no=p2(n)+'/FUEL/PPA-SITE/'+BA_ROMAN[now.getMonth()]+'/'+now.getFullYear(), f=function(v){return n0(v);};
  var TH='<table class="dt"><colgroup><col style="width:4%"><col style="width:11%"><col style="width:14%"><col style="width:14%"><col style="width:11%"><col style="width:17%"><col style="width:12%"><col style="width:17%"></colgroup><thead><tr><th>No</th><th>Tanggal</th><th>Qty Total SS6</th><th>Qty Total SAP</th><th>Gap Inputan</th><th>Total Unit Transaksi (SS6)</th><th>Status</th><th>Keterangan</th></tr></thead><tbody>';
  var rowH=function(r,i){ return '<tr><td>'+(i+1)+'</td><td>'+baKey(r.key,'.')+'</td><td class="r">'+f(r.s)+'</td><td class="r">'+f(r.a)+'</td><td class="r"><b>'+(r.pres?'-':f(r.dev))+'</b></td><td><b>'+f(r.trx)+' transaksi</b></td><td><b>'+(r.pres?'presisi':'tidak presisi')+'</b></td><td>'+(r.pres?'-':r.inc+' unit selisih')+'</td></tr>'; };
  var totH='<tr class="tot"><td colspan="2">TOTAL</td><td class="r">'+f(T.s)+'</td><td class="r">'+f(T.a)+'</td><td class="r">'+(Math.round(T.s-T.a)?f(T.s-T.a):'-')+'</td><td>'+f(T.trx)+' transaksi</td><td>'+T.ok+' / '+T.act+' presisi</td><td>'+(bad?bad+' hari selisih':'-')+'</td></tr>';
  var bw=baWordingGet('presisi-unit'), bctx=baWordingCtx({from:D.from,to:D.to});
  var intro='<h1>'+esc(bw&&bw.judul?baWordingText(bw.judul,bctx):'BERITA ACARA')+'</h1><h2>NO: '+no+'</h2>'+
    '<table class="meta"><tr><td>Perihal</td><td>: '+esc(bw&&bw.perihal?baWordingText(bw.perihal,bctx):'Presisi Penginputan SS6 SAP')+'</td></tr><tr><td>Tempat</td><td>: PPA SITE BIB</td></tr></table>'+
    '<p style="text-indent:10mm">'+(bw&&bw.intro?esc(baWordingText(bw.intro,bctx)):'Pada hari '+BA_HARI[now.getDay()]+', '+baTgl(now)+' shift-0'+sh+' telah dilakukan pemeriksaan inputan SS6 dan SAP dan dinyatakan bahwa report dari tanggal '+baKey(D.from,'-')+' sampai tanggal '+baKey(D.to,'-')+
      (bad?' terdapat <b>'+bad+' hari tidak presisi</b>, dengan rincian sebagai berikut :':' data telah sesuai dengan rincian sebagai berikut :'))+'</p>';
  sg=baWordingSg('presisi-unit',sg);
  var closing='<div class="close"><p>'+esc(bw&&bw.penutup?baWordingText(bw.penutup,bctx):'Demikian Berita Acara ini dibuat, mohon untuk dapat diperbaiki sebagaimana mestinya.')+'</p>'+
    '<div class="dt-r">Tanah Bumbu, '+baTgl(now)+'</div>'+
    '<table class="sg"><tr><td>Dibuat Oleh,</td><td>Diketahui Oleh,</td><td>Disetujui Oleh,</td></tr><tr><td class="sp"></td><td class="sp"></td><td class="sp"></td></tr>'+
    '<tr>'+sg.map(function(x){return '<td><div class="nm">'+esc(x[0])+'</div></td>';}).join('')+'</tr><tr>'+sg.map(function(x){return '<td>'+esc(x[1])+'</td>';}).join('')+'</tr></table></div>';
  // ---- pagination (mm) bp1: area isi 220mm, CAP 216mm per halaman
  var CAP=216, H_INTRO=50, H_TH=8, H_ROW=6.4, H_TOT=6.8, H_CLOSE=54, pages=[], cur='', used=0, inTbl=false; /* ba-penutup: intro nyata +-50, penutup rapat +-54 (dulu 64/70 -> penutup terdorong halaman kosong) */
  var newPage=function(){ if(inTbl){ cur+='</tbody></table>'; inTbl=false; } pages.push(cur); cur=''; used=0; };
  cur+=intro; used+=H_INTRO;
  list.forEach(function(r,i){ if(used+(inTbl?0:H_TH)+H_ROW>CAP) newPage(); if(!inTbl){ cur+=TH; used+=H_TH; inTbl=true; } cur+=rowH(r,i); used+=H_ROW; });
  if(used+(inTbl?0:H_TH)+H_TOT>CAP) newPage(); if(!inTbl){ cur+=TH; used+=H_TH; inTbl=true; } cur+=totH+'</tbody></table>'; inTbl=false; used+=H_TOT;
  if(used+H_CLOSE>CAP) newPage(); cur+=closing; pages.push(cur);
  var note=function(i){ return '<div class="nt"><span>PRINT-'+('00'+n).slice(-3)+' · tarikan '+baKey(D.from,'-')+' s/d '+baKey(D.to,'-')+'</span><span>Hal '+(i+1)+'/'+pages.length+' · dicetak '+baTgl(now)+' '+p2(now.getHours())+':'+p2(now.getMinutes())+' · '+esc(S.user&&S.user.name||'')+'</span></div>'; };
  return '<!doctype html><html><head><meta charset="utf-8"><title>BA Presisi '+no.replace(/\//g,'-')+'</title><style>'+
    '@page{size:A4;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0}body{font-family:Calibri,Carlito,"Segoe UI",Arial,sans-serif;font-size:11pt;color:#111;-webkit-print-color-adjust:exact;print-color-adjust:exact}'+
    '.pg{position:relative;width:210mm;height:296.5mm;overflow:hidden;background:#fff;page-break-after:always;break-after:page}.pg:last-child{page-break-after:auto;break-after:auto}'+
    '.hd{position:absolute;top:0;left:0;width:210mm;height:37mm;overflow:hidden}.ft{position:absolute;bottom:0;left:0;width:210mm;height:31mm;overflow:hidden}.hd img{width:210mm;height:37mm;object-fit:contain;object-position:top center;display:block}.ft img{width:210mm;height:31mm;object-fit:contain;object-position:bottom center;display:block}'+
    '.bd{position:absolute;top:40mm;left:18mm;right:18mm;bottom:37mm}'+
    '.nt{position:absolute;bottom:32mm;left:18mm;right:18mm;font-size:7.5pt;color:#777;display:flex;justify-content:space-between}'+
    'h3.sec{font-size:11pt;margin:8px 0 3px;color:#1F3B5E}p.note{font-size:8.5pt;color:#555;text-align:left;margin:2px 0}h1{font-size:12pt;text-align:center;margin:0 auto;padding-bottom:3px;border-bottom:1.5px solid #111;width:62mm}h2{font-size:12pt;text-align:center;margin:6px 0 10px}'+
    '.meta{border-collapse:collapse}.meta td{padding:1px 0;font-weight:bold}.meta td:first-child{width:24mm}p{line-height:1.45;text-align:justify;margin:7px 0}'+
    'table.dt{width:100%;table-layout:fixed;border-collapse:collapse;font-size:8.6pt;margin:3px 0 5px}table.dt th{border:1px solid #111;padding:2px 1px;background:#F2F2F2;height:8mm}table.dt td{border:1px solid #111;padding:0 2px;text-align:center;height:6.4mm;white-space:nowrap;overflow:hidden}table.dt td.r{text-align:right}'+
    'table.dt tr.tot td{font-weight:bold;background:#F7F7F7}.close p{margin:3px 0}.sg{width:100%;margin-top:2px;border-collapse:collapse}.sg td{text-align:center;width:33%;vertical-align:top;padding:1px 0}.sg .sp{height:16mm}.sg .nm{border-bottom:1px solid #111;margin:0 6mm;padding-bottom:1px;font-weight:bold}'+
    '.dt-r{text-align:right;margin:6px 0 2px}'+
    '@media screen{body{background:#7d8590;padding:16px 0}.pg{margin:0 auto 16px;box-shadow:0 2px 12px rgba(0,0,0,.35)}}'+
    '</style></head><body>'+pages.map(function(c,i){ return '<div class="pg"><div class="hd"><img src="'+BA_LH.h+'"></div><div class="bd">'+c+'</div>'+note(i)+'<div class="ft"><img src="'+BA_LH.f+'"></div></div>'; }).join('')+'</body></html>';
}

/* ================== TRACKING: BA REKONSIL UNIT (landscape) & BA UNIT SARANA (portrait) ================== */
var BAU_IC={save:'<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8"/><path d="M7 3v5h8"/></svg>',add:'<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',dl:'<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/></svg>',up:'<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5"/><path d="M12 3v12"/></svg>'};
var BAU_LBL={REKONSIL:'Monthly',SARANA:'Daily',FLOWMETER:'Flowmeter'};
var BAU_PAGES=['MONTHLY UNIT BACKCHARGER','MONITORING SARANA'], BAU_AUTO={'MONITORING SARANA':1};   // MONITORING SARANA: otomatis semua LV dari master unit, filter vendor/unit/departemen
var BAU_DEPT={'1':'OPR','2':'HCGA','3':'Engineering','4':'Plant','5':'Produksi','6':'ACD','7':'SHE','8':'SCM','9':'SPT'};
function bauDept(vendor,unit){ if(String(vendor||'').trim().toUpperCase()!=='PPA') return '-'; var m=String(unit||'').trim().toUpperCase().match(/^(?:LV|MH|BUS|BS|ELF|HC)-? ?([1-9])/); return m?BAU_DEPT[m[1]]:'-'; }
function bauDeptOk(vendor,unit,depts){ if(String(vendor||'').trim().toUpperCase()!=='PPA'||!depts||depts.length>=9) return true; var d=bauDept(vendor,unit); return d==='-'||depts.indexOf(d)>=0; }
function bauUnitKind(r,auto){ var j=String(r[1]||'').trim().toUpperCase(), std=String(r[5]||'').trim().toUpperCase(), k1=String(r[7]||'').trim().toUpperCase(), k2=String(r[8]||'').trim().toUpperCase();
  if(auto) return j==='LV'||j==='MANHAUL (MH)'||j==='BUS'||j==='ELF'||j==='UNIT KODE HC'||/^(LV|MH|BUS|ELF|HC)[- ]/.test(std);
  return k1==='A2B'||k1==='A2S'||k2==='A2B'||k2==='A2S'||['EXCAVATOR','DOZER','GRADER','DUMP TRUCK','COMPACTOR','DRILLING MACHINE','WHEEL LOADER'].indexOf(j)>=0; }
function bauKey(){ var b=document.querySelector('#tabs button[data-p="'+S.page+'"]'); return b?b.textContent.trim():''; }
function bauDays(a,b){ var o=[],d=a; while(d<=b&&o.length<62){ o.push(d); d=fuKeyAdd(d,1); } return o; }
function fuKeyAdd(k,n){ var d=new Date(k+'T00:00:00Z'); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10); }
function bauDefRng(auto){ var m=(S.data&&S.data.month)||fuMonth(); if(!auto){ var d=new Date(Date.UTC(+m.slice(0,4),+m.slice(5,7)-2,1)); m=d.toISOString().slice(0,7); } var last=new Date(Date.UTC(+m.slice(0,4),+m.slice(5,7),0)).getUTCDate(); return [m+'-01',m+'-' +p2(last)]; }
function bauSummary(rows){
  var by={};
  (rows||[]).slice().sort(function(a,b){ return String(a.vendor||'').localeCompare(String(b.vendor||''))||String(a.unit).localeCompare(String(b.unit),undefined,{numeric:true})||String(a.d).localeCompare(String(b.d))||((a.shift||0)-(b.shift||0)); })
    .forEach(function(r){ var k=(r.vendor||'-')+'|'+r.unit; (by[k]=by[k]||[]).push(r); });
  return Object.keys(by).sort().map(function(k){ var L=by[k], ber=L.filter(function(r){ return r.km!==''&&r.km!=null&&isFinite(Number(r.km)); });
    var total=L.reduce(function(a,r){return a+(Number(r.vol)||0);},0), hitung=total-(Number(L[0].vol)||0);
    var awal=ber.length?Number(ber[0].km):null, akhir=ber.length?Number(ber[ber.length-1].km):null;
    var totalKm=awal!=null&&akhir!=null&&akhir>awal?akhir-awal:0;
    return {vendor:L[0].vendor||'-',dept:L[0].dept||bauDept(L[0].vendor,L[0].unit),unit:L[0].unit,trx:L.length,kmAwal:awal,kmAkhir:akhir,totalKm:totalKm,totalLiter:total,literHitung:hitung,kml:hitung>0&&totalKm>0?Math.round(totalKm/hitung*10)/10:null}; });
}
function bauKml(v){ return v==null?'-':Number(v).toFixed(1).replace('.',','); }
function bauSummaryTable(sum){
  return '<table class="dense bau-t"><thead><tr><th>No</th><th>Vendor</th><th>Departemen</th><th>Unit</th><th>Transaksi</th><th>KM Awal</th><th>KM Akhir</th><th>Total KM</th><th>Total Liter</th><th>Liter Hitung</th><th>KM/Liter</th></tr></thead><tbody>'+
    ((sum||[]).map(function(r,i){ return '<tr><td class="c">'+(i+1)+'</td><td class="c">'+esc(r.vendor)+'</td><td class="c">'+esc(r.dept||bauDept(r.vendor,r.unit))+'</td><td class="c"><b>'+esc(r.unit)+'</b></td><td class="r num">'+n0(r.trx)+'</td><td class="r num">'+(r.kmAwal==null?'-':n0(r.kmAwal))+'</td><td class="r num">'+(r.kmAkhir==null?'-':n0(r.kmAkhir))+'</td><td class="r num">'+n0(r.totalKm)+'</td><td class="r num">'+n0(r.totalLiter)+'</td><td class="r num">'+n0(r.literHitung)+'</td><td class="r num"><b>'+bauKml(r.kml)+'</b></td></tr>'; }).join('')||'<tr><td colspan="11" class="empty">Belum ada data</td></tr>')+
    '</tbody></table>';
}
function bauSummaryUnit(T){
  return (T.rows||[]).map(function(r){ var ss6=0,sap=0,beda=0;
    (r.vals||[]).forEach(function(c){ var a=Number(c.v)||0,b=Number(c.sap)||0; ss6+=a; sap+=b; if(Math.round(a)!==Math.round(b)) beda++; });
    return {vendor:String(r.owner||'-').trim().toUpperCase()||'-',unit:r.code,ss6:ss6,sap:sap,selisih:ss6-sap,hariBeda:beda,status:beda?'BELUM PRESISI':'PRESISI'}; });
}
function bauUnitAdaIsi(r){ return (r.vals||[]).some(function(c){ return (Number(c.v)||0)!==0||(Number(c.sap)||0)!==0; }); }
function bauSummaryUnitTable(sum){
  var tot=function(k){ return sum.reduce(function(a,r){return a+r[k];},0); };
  return '<table class="dense bau-t"><thead><tr><th>No</th><th>Vendor</th><th>Unit</th><th>Total SS6 (Liter)</th><th>Total SAP (Liter)</th><th>Selisih SS6-SAP</th><th>Hari Beda</th><th>Status</th></tr></thead><tbody>'+
    ((sum||[]).map(function(r,i){ return '<tr'+(r.hariBeda?' class="red"':'')+'><td class="c">'+(i+1)+'</td><td class="c">'+esc(r.vendor)+'</td><td class="c"><b>'+esc(r.unit)+'</b></td><td class="r num">'+n0(r.ss6)+'</td><td class="r num">'+n0(r.sap)+'</td><td class="r num'+(r.selisih?' rd':'')+'"><b>'+n0(r.selisih)+'</b></td><td class="r num">'+n0(r.hariBeda)+'</td><td class="c">'+esc(r.status)+'</td></tr>'; }).join('')||'<tr><td colspan="8" class="empty">Belum ada data</td></tr>')+
    '</tbody><tfoot><tr><td colspan="3">TOTAL</td><td class="r num">'+n0(tot('ss6'))+'</td><td class="r num">'+n0(tot('sap'))+'</td><td class="r num">'+n0(tot('selisih'))+'</td><td class="r num">'+n0(tot('hariBeda'))+'</td><td></td></tr></tfoot></table>';
}
function bauExportUnit(st){
  if(!st.T){ toast('Tunggu data selesai dimuat'); return; }
  if(st.mode==='SARANA'){ bauExportSarana(st,'MONTHLY_UNIT_BACKCHARGER'); return; }
  var T=st.T, sum=bauSummaryUnit(T), wb=XLSX.utils.book_new();
  var ws1=XLSX.utils.aoa_to_sheet([['NO','VENDOR','UNIT','TOTAL SS6 (LITER)','TOTAL SAP (LITER)','SELISIH SS6-SAP','HARI BEDA','STATUS']]
    .concat(sum.map(function(r,i){ return [i+1,r.vendor,r.unit,r.ss6,r.sap,r.selisih,r.hariBeda,r.status]; }))
    .concat([['','','TOTAL',sum.reduce(function(a,r){return a+r.ss6;},0),sum.reduce(function(a,r){return a+r.sap;},0),sum.reduce(function(a,r){return a+r.selisih;},0),sum.reduce(function(a,r){return a+r.hariBeda;},0),'']]));
  ws1['!cols']=[{wch:6},{wch:16},{wch:22},{wch:18},{wch:18},{wch:16},{wch:12},{wch:16}];
  XLSX.utils.book_append_sheet(wb,ws1,'SUMMARY');
  var detail=function(src){ return XLSX.utils.aoa_to_sheet([['NO','VENDOR','CODE UNIT'].concat(T.days.map(function(d){return +d.slice(8,10);})).concat(['TOTAL'])]
    .concat(T.rows.map(function(r,i){ var vals=r.vals.map(function(c){ var v=src==='SAP'?c.sap:c.v; return v===''||v==null?'':Number(v); });
      return [i+1,String(r.owner||'-').trim().toUpperCase()||'-',r.code].concat(vals).concat([vals.reduce(function(a,v){return a+(Number(v)||0);},0)]); }))
    .concat([['','TOTAL',''].concat(T.days.map(function(_,j){ return T.rows.reduce(function(a,r){ var c=r.vals[j]||{}; return a+(Number(src==='SAP'?c.sap:c.v)||0); },0); }))
      .concat([T.rows.reduce(function(a,r){ return a+r.vals.reduce(function(x,c){ return x+(Number(src==='SAP'?c.sap:c.v)||0); },0); },0)])])); };
  var ws2=detail('SS6'); ws2['!cols']=[{wch:6},{wch:16},{wch:22}].concat(T.days.map(function(){return {wch:9};})).concat([{wch:14}]);
  XLSX.utils.book_append_sheet(wb,ws2,'DETAIL SS6');
  var ws3=detail('SAP'); ws3['!cols']=ws2['!cols'];
  XLSX.utils.book_append_sheet(wb,ws3,'DETAIL SAP');
  var ven=(st.vendors&&st.vendors.length?st.vendors.join('-'):'SEMUA');
  XLSX.writeFile(wb,'MONTHLY_UNIT_BACKCHARGER_'+ven.replace(/[^A-Z0-9]+/gi,'_')+'_'+st.rng[0]+'_'+st.rng[1]+'.xlsx');
}
function bauExportSarana(st,prefix){
  if(!st.T||st.mode!=='SARANA'){ toast('Tunggu data selesai dimuat'); return; }
  if(st.vendors&&st.vendors.length&&st.T.rows.some(function(r){return st.vendors.indexOf(String(r.vendor||'').trim().toUpperCase())<0;})){ toast('Data belum sesuai vendor terpilih, tunggu muat ulang selesai'); return; }
  var sum=st.T.summary||bauSummary(st.T.rows), wb=XLSX.utils.book_new();
  var ws1=XLSX.utils.aoa_to_sheet([['NO','VENDOR','DEPARTEMEN','UNIT','TRANSAKSI','KM AWAL','KM AKHIR','TOTAL KM','TOTAL LITER','LITER HITUNG','KM/LITER']]
    .concat(sum.map(function(r,i){ return [i+1,r.vendor,r.dept||bauDept(r.vendor,r.unit),r.unit,r.trx,r.kmAwal,r.kmAkhir,r.totalKm,r.totalLiter,r.literHitung,r.kml]; })));
  ws1['!cols']=[{wch:6},{wch:14},{wch:16},{wch:20},{wch:12},{wch:14},{wch:14},{wch:12},{wch:14},{wch:14},{wch:12}];
  XLSX.utils.book_append_sheet(wb,ws1,'SUMMARY KM-LITER');
  var ws2=XLSX.utils.aoa_to_sheet([['NO','VENDOR','DEPARTEMEN','TANGGAL','UNIT','FUEL (LITER)','KM UNIT','KM','SHIFT']]
    .concat(st.T.rows.map(function(r,i){ return [i+1,r.vendor||'-',r.dept||bauDept(r.vendor,r.unit),r.d,r.unit,Number(r.vol)||0,r.kmu,r.km===''?'':Number(r.km),r.shift]; })));
  ws2['!cols']=[{wch:6},{wch:14},{wch:16},{wch:14},{wch:20},{wch:14},{wch:18},{wch:14},{wch:10}];
  XLSX.utils.book_append_sheet(wb,ws2,'DETAIL PENGISIAN');
  var ven=(st.vendors||[]).join('-')||'SEMUA';
  if(st.depts&&st.depts.length&&st.depts.length<9) ven+='_'+st.depts.join('-');
  if(st.unitsSel&&st.unitsSel.length) ven+='_'+st.unitsSel.length+'UNIT';
  XLSX.writeFile(wb,(prefix||'MONITORING_SARANA')+'_'+ven.replace(/[^A-Z0-9]+/gi,'_')+'_'+st.rng[0]+'_'+st.rng[1]+'.xlsx');
}
/** susun baris tabel dari data server (dipakai untuk tampilan & snapshot BA) */
function bauBuild(mode,units,R,from,to){
  var days=bauDays(from,to), G=R.grid||{};
  var bad=function(x){ return !!x&&Math.round(x.s)!==Math.round(x.a); };
  if(mode==='SARANA'){
    var ord={}, ven={}; units.forEach(function(u,i){ ord[u.std]=i; ven[u.std]=String(u.owner||'-').trim().toUpperCase()||'-'; });
    var L=(R.trx||[]).filter(function(t){return ord[t.unit]!=null;}).slice().sort(function(a,b){ return (ord[a.unit]-ord[b.unit])||a.d.localeCompare(b.d)||(a.shift-b.shift)||String(a.time).localeCompare(String(b.time)); });
    var rows=L.map(function(t,i){ var x=(G[t.unit]||{})[t.d]; return {no:i+1,vendor:ven[t.unit]||'-',dept:bauDept(ven[t.unit],t.unit),d:t.d,unit:t.unit,vol:t.vol,kmu:'S.'+(t.shift||'-')+'.KM-'+(t.hm===''?'-':t.hm),km:t.hm,shift:t.shift,red:bad(x)}; });
    return {mode:mode,days:days,rows:rows,summary:bauSummary(rows),vendors:units.map(function(u){return String(u.owner||'-').trim().toUpperCase()||'-';}).filter(function(v,i,a){return a.indexOf(v)===i;}).sort(),total:rows.reduce(function(a,r){return a+(Number(r.vol)||0);},0),nred:rows.filter(function(r){return r.red;}).length};
  }
  var tot=days.map(function(){return 0;}), nred=0;
  var rows=units.map(function(u,i){ var g=G[u.std]||{}, t=0, any=false;
    var vals=days.map(function(d,j){ var x=g[d]; if(!x||(!x.s&&!x.a)) return {v:''}; var r=bad(x); if(r) any=true; t+=x.s; tot[j]+=x.s; return {v:Math.round(x.s),red:r,sap:Math.round(x.a)}; });
    if(any) nred++; return {no:i+1,owner:u.owner,code:u.std,vals:vals,total:Math.round(t),red:any}; });
  var T={mode:mode,days:days,rows:rows,dayTot:tot.map(Math.round),total:Math.round(tot.reduce(function(a,b){return a+b;},0)),nred:nred}; T.summary=bauSummaryUnit(T); T.totalSap=T.summary.reduce(function(a,r){return a+r.sap;},0); return T;
}
function bauTable(T,edit){ // edit = cell bisa diketik (form edit BA)
  var ce=edit?' contenteditable="true"':'', nv=function(v){ return v===''||v==null?'':n0(v); };
  if(T.mode==='TABLE'){ var al=function(i){ var a=T.cols[i].a; return a==='r'?' class="r num"':a==='c'?' class="c"':''; };
    return '<table class="dense bau-t"><thead><tr>'+T.cols.map(function(c){return '<th>'+esc(c.h)+'</th>';}).join('')+'</tr></thead><tbody>'+
      (T.rows.map(function(r,i){ return '<tr data-i="'+i+'"'+(r.red?' class="red"':'')+'>'+r.c.map(function(v,j){ return '<td'+al(j)+ce+' data-c="'+j+'">'+esc(v)+'</td>'; }).join('')+'</tr>'; }).join('')||'<tr><td colspan="'+T.cols.length+'" class="empty">Belum ada data</td></tr>')+
      '</tbody>'+(T.foot?'<tfoot><tr>'+T.foot.map(function(v,j){ return '<td'+al(j)+ce+' data-fc="'+j+'">'+esc(v)+'</td>'; }).join('')+'</tr></tfoot>':'')+'</table>'; }
  if(T.mode==='SARANA'){
    return '<table class="dense bau-t"><thead><tr><th>No</th><th>Vendor</th><th>Departemen</th><th>Tanggal</th><th>Unit</th><th>Fuel (Liter)</th><th>KM Unit</th><th>KM</th><th>Shift</th></tr></thead><tbody>'+
      (T.rows.map(function(r,i){ return '<tr data-i="'+i+'"'+(r.red?' class="red"':'')+'><td class="c">'+(i+1)+'</td><td class="c"'+ce+' data-f="vendor">'+esc(r.vendor||'-')+'</td><td class="c"'+ce+' data-f="dept">'+esc(r.dept||bauDept(r.vendor,r.unit))+'</td><td class="c"'+ce+' data-f="d">'+esc(edit?r.d:baKey(r.d,'/'))+'</td><td class="c"'+ce+' data-f="unit">'+esc(r.unit)+'</td><td class="r num"'+ce+' data-f="vol">'+nv(r.vol)+'</td><td class="c"'+ce+' data-f="kmu">'+esc(r.kmu)+'</td><td class="r num"'+ce+' data-f="km">'+esc(r.km)+'</td><td class="c"'+ce+' data-f="shift">'+esc(r.shift)+'</td></tr>'; }).join('')||'<tr><td colspan="9" class="empty">Belum ada transaksi SS6 untuk unit & tanggal ini</td></tr>')+
      '</tbody><tfoot><tr><td colspan="5">TOTAL</td><td class="r num">'+n0(T.total)+'</td><td colspan="3"></td></tr></tfoot></table>';
  }
  return '<table class="dense bau-t bau-g"><thead><tr><th>No</th><th>Vendor</th><th>Code unit</th>'+T.days.map(function(d){return '<th>'+(+d.slice(8,10))+'</th>';}).join('')+'<th>Total</th></tr></thead><tbody>'+
    (T.rows.map(function(r,i){ return '<tr data-i="'+i+'"><td class="c">'+(i+1)+'</td><td'+ce+' data-f="owner">'+esc(r.owner)+'</td><td class="mono'+(r.red?' rd':'')+'"'+ce+' data-f="code"><b>'+esc(r.code)+'</b></td>'+
      r.vals.map(function(c,j){ return '<td class="r num'+(c.red?' rd':'')+'"'+ce+' data-j="'+j+'"'+(c.red&&!edit?' title="SAP '+n0(c.sap)+' · belum presisi"':'')+'>'+nv(c.v)+'</td>'; }).join('')+'<td class="r num'+(r.red?' rd':'')+'"><b>'+(r.total?n0(r.total):'-')+'</b></td></tr>'; }).join('')||'<tr><td colspan="'+(T.days.length+4)+'" class="empty">Belum ada unit</td></tr>')+
    '</tbody><tfoot><tr><td colspan="3">TOTAL</td>'+T.dayTot.map(function(v){return '<td class="r num">'+(v?n0(v):'-')+'</td>';}).join('')+'<td class="r num">'+n0(T.total)+'</td></tr></tfoot></table>';
}
function bauText(mode,T,from,to,now){ now=now||new Date(); var sh=(now.getHours()>=6&&now.getHours()<18)?1:2;
  if(mode==='FLOWMETER') return baWordingApplyDoc('presisi-flowmeter',{from:from,to:to,judul:'BERITA ACARA PRESISI FLOWMETER',perihal:'PRESISI FLOWMETER FUEL TRUCK',tempat:'PPA SITE BIB',
    intro:'Pada hari '+BA_HARI[now.getDay()]+', '+baTgl(now)+' shift-0'+sh+' telah dilakukan pemeriksaan flowmeter fuel truck terhadap inputan SS6 dan SAP periode tanggal '+baKey(from,'-')+' sampai tanggal '+baKey(to,'-')+
      (T.nred?', terdapat '+T.nred+' FT dengan deviasi di atas 0,30% (ditandai merah), dengan rincian sebagai berikut :':' dengan rincian sebagai berikut :'),
    penutup:'Demikian Berita Acara ini dibuat untuk dapat dipergunakan sebagaimana mestinya.',kota:'Tanah Bumbu',tgl:now.toISOString().slice(0,10)});
  return baWordingApplyDoc(mode==='SARANA'?'sarana':'backcharger',{from:from,to:to,judul:mode==='SARANA'?'BERITA ACARA UNIT SARANA':'BERITA ACARA REKONSIL UNIT', perihal:mode==='SARANA'?'REKONSIL REFUELING UNIT SUPPORT':'REKONSIL REFUELING UNIT', tempat:'PPA SITE BIB',
    intro:'Pada hari '+BA_HARI[now.getDay()]+', '+baTgl(now)+' shift-0'+sh+' telah dilakukan pemeriksaan inputan SS6 dan SAP dan dinyatakan bahwa report dari tanggal '+baKey(from,'-')+' sampai tanggal '+baKey(to,'-')+
      (T.nred?' terdapat data yang belum sesuai (ditandai merah), dengan rincian sebagai berikut :':' data telah sesuai rincian sebagai berikut :'),
    penutup:'Demikian Berita Acara ini dibuat, mohon untuk dapat diperbaiki sebagaimana mestinya.', kota:'Tanah Bumbu', tgl:now.toISOString().slice(0,10)}); }
function pgBaUnit(){
  if(!window.__bauDdOutside){ window.__bauDdOutside=1;
    document.addEventListener('click',function(e){ document.querySelectorAll('details.bau-dd[open]').forEach(function(d){ if(!d.contains(e.target)) d.open=false; }); });
    document.addEventListener('keydown',function(e){ if(e.key==='Escape') document.querySelectorAll('details.bau-dd[open]').forEach(function(d){ d.open=false; }); }); }
  var key=bauKey(), el=$('#page'); el.onclick=null; F.bau=F.bau||{};
  var auto=!!BAU_AUTO[key], st=F.bau[key]||(F.bau[key]={mode:auto?'SARANA':'REKONSIL',rng:bauDefRng(auto),units:null,bad:[],owner:'',vendors:lsGet('bauVendors_'+key)||(auto?['PPA']:null),depts:lsGet('bauDepts_'+key),unitsSel:lsGet('bauUnitsSel_'+key),unitQ:''}); st.mode=auto?'SARANA':'REKONSIL'; if(auto&&(!Array.isArray(st.vendors)||!st.vendors.length)) st.vendors=['PPA']; if(!auto&&st.vendors&&(!Array.isArray(st.vendors)||!st.vendors.length)) st.vendors=null;
  if(!Array.isArray(st.depts)||!st.depts.length) st.depts=Object.keys(BAU_DEPT).map(function(k){return BAU_DEPT[k];});
  if(st.unitsSel&&!Array.isArray(st.unitsSel)) st.unitsSel=null;
  var storedVendors=function(){ var o=[]; (st.units||[]).forEach(function(u){ var v=String(u.owner||'-').trim().toUpperCase()||'-'; if(o.indexOf(v)<0) o.push(v); }); return o; };
  var effUnits=function(){ var A=(st.units||[]).slice(); return A; if(auto||!st.masterUnits||!st.vendors) return A;
    var have={}; A.forEach(function(u){have[u.std]=1;});
    st.masterUnits.forEach(function(u){ if(!have[u.std]&&st.vendors.indexOf(u.owner)>=0){ A.push(u); have[u.std]=1; } }); return A; };
  var UF=function(){ return effUnits().filter(function(u){ var v=String(u.owner||'-').trim().toUpperCase()||'-';
    if(st.vendors&&st.vendors.indexOf(v)<0) return false;
    if(auto&&!bauDeptOk(v,u.std,st.depts)) return false;
    if(st.unitsSel&&st.unitsSel.indexOf(u.std)<0) return false;
    return true; }); };
  var pruneSel=function(){ if(!st.unitsSel) return; var ok={}; effUnits().forEach(function(u){ var v=String(u.owner||'-').trim().toUpperCase()||'-';
      if((!st.vendors||st.vendors.indexOf(v)>=0)&&(!auto||bauDeptOk(v,u.std,st.depts))) ok[u.std]=1; });
    var keep=st.unitsSel.filter(function(x){return ok[x];}); st.unitsSel=keep.length?keep:null; lsSet('bauUnitsSel_'+key,st.unitsSel); };
  var b=document.querySelector('#tabs button[data-p="'+S.page+'"]'), sec=b?b.dataset.s:'';
  var bauTitle=auto?'Monitoring Sarana':'Monthly Unit Backcharger';
  var bauDesc=auto?'Data Monitoring Sarana LV, MH, BUS, ELF, HC: summary KM/Liter dan detail transaksi pengisian.':'Data Unit Backcharger A2B dan A2S: summary SS6 vs SAP per unit vendor, lalu detail liter per tanggal.';
  el.innerHTML='<div class="card bau-head"><div class="bau-head-top"><div class="bau-head-t"><div class="bau-crumb">Berita Acara <span>/</span> <b>'+esc(key)+'</b></div><h2>'+bauTitle+'</h2><p>'+bauDesc+'</p></div>'+
      '<div class="bau-head-act">'+baSelHtml()+'<span class="bau-data-kind">'+(auto?'Daily · KM/Liter':'Monthly · SS6 vs SAP')+'</span>'+'<button class="btn bau-btn-white" id="bauExport">Export Excel</button><button class="btn-add bau-btn-primary" id="bauSave"><i>'+BAU_IC.add+'</i>Buat BA</button></div></div>'+
    '<div class="bau-toolbar'+((st.vendors&&st.vendors.indexOf('PPA')>=0)?' bau-toolbar-auto':'')+'">'+
      '<label class="bau-field"><span>Periode</span><span class="rng bau-rng"><input type="date" id="bauA" value="'+st.rng[0]+'"><span>s/d</span><input type="date" id="bauB" value="'+st.rng[1]+'"></span></label>'+
      '<div class="bau-field bau-field-vendor"><span>Vendor</span><div class="bau-ddwrap" id="bauVendors"><div class="empty">Memuat vendor…</div></div></div>'+
      (auto?'<div class="bau-field bau-field-dept'+(st.vendors&&st.vendors.indexOf('PPA')>=0?'':' bau-hide')+'" id="bauDeptField"><span>Departemen PPA</span><div class="bau-ddwrap" id="bauDepts"><div class="empty">Memuat departemen…</div></div></div>':'')+
      '<div class="bau-field bau-field-unit"><span>Unit</span><div class="bau-ddwrap" id="bauUnits"><div class="empty">Memuat unit…</div></div></div><div class="bau-result"><b id="bauN">—</b><small>hasil filter</small></div></div>'+
    '<div class="bau-active" id="bauActive"></div><div class="bau-kpis" id="bauKpis"></div></div>'+
    '<datalist id="dlStd"></datalist><div id="bauBad"></div>'+
    (st.mode==='SARANA'&&auto?'<div class="card"><h3><span>Summary perhitungan KM/Liter</span></h3><div class="tbl-wrap u-hnone" id="bauSummary"><div class="empty">Memuat…</div></div></div>':st.mode==='REKONSIL'?'<div class="card"><h3><span>Summary per unit · SS6 vs SAP</span></h3><div class="tbl-wrap u-hnone" id="bauSummary"><div class="empty">Memuat…</div></div></div>':'')+'<div class="card"><h3><span>'+(st.mode==='SARANA'?'Detail pengisian · transaksi per unit':'Detail unit · SS6 per tanggal')+' · '+fdate(st.rng[0])+' – '+fdate(st.rng[1])+'</span><span class="bau-lg"><i></i>merah = SAP belum diinput / belum presisi</span></h3><div class="tbl-wrap u-hnone" id="bauTbl"><div class="empty">Memuat…</div></div></div>'+
    '<div class="card"><h3><span>BA tersimpan</span></h3><div class="tbl-wrap" id="bauDocs"><div class="empty">Memuat…</div></div></div>';
  var ch=function(){ var a=$('#bauA').value,z=$('#bauB').value||a; if(!a) return; if(z<a) z=a; st.rng=[a,z]; pgBaUnit(); };
  $('#bauA').onchange=ch; $('#bauB').onchange=ch; baSelBind();
  var saveUnits=function(list){ loading(true,'Menyimpan unit…'); return run('apiBaUnitsSave',S.token,key,list).then(function(u){ loading(false); st.units=u; drawUnits(); loadData(); }).catch(fail); };
  var check=function(rows){ loading(true,'Mengecek kode unit ke master presisi…');
    return run('apiBaUnitsCheck',S.token,rows).then(function(r){ loading(false);
      var have={}; (st.units||[]).forEach(function(u){have[u.std]=1;}); var add=r.ok.filter(function(u){ if(have[u.std]) return false; have[u.std]=1; return true; });
      st.bad=st.bad.concat(r.bad); drawBad();
      if(r.bad.length) toast(r.bad.length+' kode belum sesuai unit standar, pilih rekomendasi',4500);
      if(add.length) return saveUnits((st.units||[]).concat(add)).then(function(){ toast(add.length+' unit ditambahkan'); });
      if(!r.bad.length) toast('Unit sudah ada di daftar');
    }).catch(fail); };
  var drawKpis=function(){ var box=$('#bauKpis'); if(!box) return; var T=st.T, U=UF(), k;
    if(st.mode==='SARANA'){ var sum=(T&&T.summary)||[], tk=sum.reduce(function(a,r){return a+(r.totalKm||0);},0), lh=sum.reduce(function(a,r){return a+(r.literHitung||0);},0);
      k=[['Unit tampil',U.length],['Total pengisian',T?n0(T.total)+' L':'—'],['Rata-rata KM/Liter',lh>0&&tk>0?bauKml(Math.round(tk/lh*10)/10):'—'],['Periode',fdate(st.rng[0])+' – '+fdate(st.rng[1])]]; }
    else { k=[['Unit tampil',U.length],['Total SS6',T?n0(T.total)+' L':'—'],['Selisih SS6 - SAP',T&&T.totalSap!=null?n0(T.total-T.totalSap)+' L':'—'],['Periode',fdate(st.rng[0])+' – '+fdate(st.rng[1])]]; }
    box.innerHTML=k.map(function(x,i){ return '<div class="bau-kpi'+(st.mode!=='SARANA'&&i===2&&T&&T.totalSap!=null&&(T.total-T.totalSap)!==0?' bad':'')+'"><small>'+x[0]+'</small><b>'+esc(x[1])+'</b></div>'; }).join(''); };
  var drawActive=function(){ var box=$('#bauActive'); if(!box) return; var A=st.units||[], chips=[];
    var allV=[]; A.forEach(function(u){ var v=String(u.owner||'-').trim().toUpperCase()||'-'; if(allV.indexOf(v)<0) allV.push(v); });
    if(st.vendors&&st.vendors.length&&st.vendors.length<allV.length) st.vendors.forEach(function(v){ chips.push({t:'Vendor '+v,k:'vendor',v:v}); });
    if(auto&&st.vendors&&st.vendors.indexOf('PPA')>=0&&st.depts&&st.depts.length<9) st.depts.forEach(function(d){ var kk=Object.keys(BAU_DEPT).filter(function(x){return BAU_DEPT[x]===d;})[0]; chips.push({t:(kk?kk+' · ':'')+d,k:'dept',v:d}); });
    if(st.unitsSel) chips.push({t:st.unitsSel.length+' unit tertentu',k:'units',v:''});
    if(String(st.unitQ||'').trim()) chips.push({t:'Cari "'+String(st.unitQ).trim()+'"',k:'q',v:''});
    box.innerHTML=chips.length?'<span class="bau-active-lb">Filter aktif:</span>'+chips.map(function(c,i){ return '<span class="bau-achip">'+esc(c.t)+'<button type="button" data-chip="'+i+'" title="Hapus filter">×</button></span>'; }).join('')+'<button type="button" class="bau-reset" id="bauReset">Reset semua</button>':'';
    box.querySelectorAll('[data-chip]').forEach(function(x){ x.onclick=function(){ var c=chips[+x.dataset.chip];
      if(c.k==='vendor'){ st.vendors=st.vendors.filter(function(v){return v!==c.v;}); lsSet('bauVendors_'+key,st.vendors); pruneSel(); drawUnits(); loadData(); loadDocs(); }
      else if(c.k==='dept'){ st.depts=st.depts.filter(function(d){return d!==c.v;}); lsSet('bauDepts_'+key,st.depts); pruneSel(); drawUnits(); loadData(); }
      else if(c.k==='units'){ st.unitsSel=null; lsSet('bauUnitsSel_'+key,null); drawUnits(); loadData(); }
      else if(c.k==='q'){ st.unitQ=''; pgBaUnit(); } }; });
    var rs=$('#bauReset'); if(rs) rs.onclick=function(){ st.vendors=auto?['PPA']:storedVendors(); st.depts=Object.keys(BAU_DEPT).map(function(k){return BAU_DEPT[k];}); st.unitsSel=null; st.unitQ='';
      lsSet('bauVendors_'+key,st.vendors); lsSet('bauDepts_'+key,st.depts); lsSet('bauUnitsSel_'+key,null); pgBaUnit(); }; };
  var drawUnits=function(){ var ddKeep={}; ['bauVenDd','bauDeptDd','bauUnitDd'].forEach(function(id){ var d=document.getElementById(id),pn=d&&d.querySelector('.bau-dd-panel'); if(pn) ddKeep[id]=pn.scrollTop; });
    var ae=document.activeElement, ddFocus=null;
    if(ae&&ae.dataset&&(ae.dataset.vendor||ae.dataset.dept||ae.dataset.unit)) ddFocus={a:ae.dataset.vendor?'data-vendor':ae.dataset.dept?'data-dept':'data-unit',v:ae.dataset.vendor||ae.dataset.dept||ae.dataset.unit};
    if(!auto&&st.units&&!st.vendors) st.vendors=storedVendors();
    var A=effUnits(), U=UF(); $('#bauN').textContent=(U.length<A.length?U.length+' dari '+A.length:U.length)+' unit'; drawActive(); drawKpis();
    var ppaOn=!!(st.vendors&&st.vendors.indexOf('PPA')>=0), dField=$('#bauDeptField');
    if(dField){ dField.classList.toggle('bau-hide',!ppaOn); var tb=dField.closest('.bau-toolbar'); if(tb) tb.classList.toggle('bau-toolbar-auto',ppaOn); }
    if($('#bauVendors')){ var cnt={}; if(st.units) st.units.forEach(function(u){ cnt[u.owner]=(cnt[u.owner]||0)+1; });
      var scnt={}; (st.units||[]).forEach(function(u){ var v=String(u.owner||'-').trim().toUpperCase()||'-'; scnt[v]=(scnt[v]||0)+1; });
      Object.keys(scnt).forEach(function(v){ cnt[v]=Math.max(cnt[v]||0,scnt[v]); });
      var allV=Object.keys(cnt).sort(), selV=!st.vendors?allV:(st.vendors||[]), wasOpen=!!($('#bauVenDd')&&$('#bauVenDd').open);
      var venLbl=allV.length&&selV.length===allV.length?'Semua vendor · '+allV.length:selV.length?selV.join(', ')+' · '+selV.length+' dipilih':'belum dipilih';
      $('#bauVendors').innerHTML='<details class="bau-dd" id="bauVenDd"'+(wasOpen?' open':'')+'><summary><span>'+esc(venLbl)+'</span><span class="bau-dd-arrow">▾</span></summary><div class="bau-dd-panel">'+
        '<div class="bau-dd-tools"><button type="button" class="btn ghost sm" data-ven-all="1">Semua</button><button type="button" class="btn ghost sm" data-ven-none="1">Kosongkan</button></div>'+
        (allV.map(function(v){ return '<label class="bau-dd-item"><input type="checkbox" data-vendor="'+esc(v)+'"'+(!st.vendors||st.vendors.indexOf(v)>=0?' checked':'')+'><b>'+esc(v)+'</b><small>'+cnt[v]+' unit</small></label>'; }).join('')||'<div class="empty">Belum ada vendor</div>')+'</div></details>';
      var applyV=function(list){ st.vendors=list; lsSet('bauVendors_'+key,st.vendors); pruneSel(); drawUnits(); loadData(); loadDocs(); };
      $('#bauVendors').querySelectorAll('[data-vendor]').forEach(function(x){ x.onchange=function(){ applyV([].map.call($('#bauVendors').querySelectorAll('[data-vendor]:checked'),function(y){return y.dataset.vendor;})); }; });
      var baV=$('#bauVendors [data-ven-all]'), bnV=$('#bauVendors [data-ven-none]');
      if(baV) baV.onclick=function(){ applyV(allV.slice()); };
      if(bnV) bnV.onclick=function(){ applyV([]); }; }
    if(auto&&$('#bauDepts')){ var dcnt={}; A.forEach(function(u){ if(String(u.owner||'').trim().toUpperCase()==='PPA'){ var d=bauDept('PPA',u.std); dcnt[d]=(dcnt[d]||0)+1; } });
      var allD=Object.keys(BAU_DEPT).sort().map(function(k){return BAU_DEPT[k];}), selD=!st.depts?allD:st.depts, wasOpenD=!!($('#bauDeptDd')&&$('#bauDeptDd').open);
      var deptLbl=selD.length===allD.length?'Semua departemen · '+allD.length:selD.length?selD.join(', ')+' · '+selD.length:'belum dipilih';
      $('#bauDepts').innerHTML='<details class="bau-dd" id="bauDeptDd"'+(wasOpenD?' open':'')+'><summary><span>'+esc(deptLbl)+'</span><span class="bau-dd-arrow">▾</span></summary><div class="bau-dd-panel">'+
        '<div class="bau-dd-tools"><button type="button" class="btn ghost sm" data-dept-all="1">Semua</button><button type="button" class="btn ghost sm" data-dept-none="1">Kosongkan</button></div>'+
        Object.keys(BAU_DEPT).sort().map(function(k){ var d=BAU_DEPT[k], known=Object.keys(dcnt).some(function(x){return x!=='-';}); return '<label class="bau-dd-item"><input type="checkbox" data-dept="'+esc(d)+'"'+(!st.depts||st.depts.indexOf(d)>=0?' checked':'')+'><b>'+k+' · '+esc(d)+'</b><small>'+(known?(dcnt[d]||0)+' unit PPA':'—')+'</small></label>'; }).join('')+'</div></details>';
      var applyD=function(list){ st.depts=list; lsSet('bauDepts_'+key,st.depts); pruneSel(); drawUnits(); loadData(); };
      $('#bauDepts').querySelectorAll('[data-dept]').forEach(function(x){ x.onchange=function(){ applyD([].map.call($('#bauDepts').querySelectorAll('[data-dept]:checked'),function(y){return y.dataset.dept;})); }; });
      var baD=$('#bauDepts [data-dept-all]'), bnD=$('#bauDepts [data-dept-none]');
      if(baD) baD.onclick=function(){ applyD(allD.slice()); };
      if(bnD) bnD.onclick=function(){ applyD([]); }; }
    var base=A.filter(function(u){ var v=String(u.owner||'-').trim().toUpperCase()||'-'; return (!st.vendors||st.vendors.indexOf(v)>=0)&&(!auto||bauDeptOk(v,u.std,st.depts)); });
    var q=String(st.unitQ||'').trim().toUpperCase(), cand=q?base.filter(function(u){ return u.std.toUpperCase().indexOf(q)>=0; }):base;
    if($('#bauUnits')){ var wasOpenU=!!($('#bauUnitDd')&&$('#bauUnitDd').open);
      var unitLbl=!st.unitsSel?'Semua unit · '+base.length:st.unitsSel.length?st.unitsSel.length+' unit dipilih':'belum dipilih';
      $('#bauUnits').innerHTML='<details class="bau-dd" id="bauUnitDd"'+(wasOpenU?' open':'')+'><summary><span>'+esc(unitLbl)+'</span><span class="bau-dd-arrow">▾</span></summary><div class="bau-dd-panel bau-unit-panel">'+
        '<div class="bau-dd-tools"><button type="button" class="btn ghost sm" data-unit-all="1">Semua</button><button type="button" class="btn ghost sm" data-unit-none="1">Kosongkan</button><small class="bau-unit-count">'+U.length+' masuk BA/export</small></div>'+
        '<input id="bauUnitQ" class="bau-unit-q" placeholder="Cari unit, contoh '+(auto?'LV-5029':'A25001')+'" autocomplete="off" value="'+esc(st.unitQ||'')+'">'+
        (cand.slice(0,240).map(function(u){ var v=String(u.owner||'-').trim().toUpperCase()||'-', d=bauDept(v,u.std);
          return '<label class="bau-dd-item" title="'+esc(u.jenis||'')+'"><input type="checkbox" data-unit="'+esc(u.std)+'"'+(!st.unitsSel||st.unitsSel.indexOf(u.std)>=0?' checked':'')+'><b>'+esc(u.std)+'</b><small>'+esc(v)+(d!=='-'?' · '+esc(d):'')+(!auto&&u.kat?' · '+esc(u.kat):'')+'</small></label>'; }).join('')
          ||'<div class="empty">'+(base.length?'Unit tidak ketemu untuk pencarian ini.':'Pilih minimal 1 vendor/departemen.')+'</div>')
        +(cand.length>240?'<div class="bau-dd-more">+'+(cand.length-240)+' unit, persempit pencarian</div>':'')+'</div></details>';
      var qU=$('#bauUnitQ'); if(qU) qU.oninput=function(){ st.unitQ=this.value; drawUnits(); var q=$('#bauUnitQ'); if(q){ q.focus(); q.setSelectionRange(q.value.length,q.value.length); } };
      $('#bauUnits').querySelectorAll('[data-unit]').forEach(function(x){ x.onchange=function(){ var cur=st.unitsSel?st.unitsSel.slice():base.map(function(u){return u.std;});
        if(x.checked){ if(cur.indexOf(x.dataset.unit)<0) cur.push(x.dataset.unit); } else cur=cur.filter(function(z){return z!==x.dataset.unit;});
        st.unitsSel=cur; lsSet('bauUnitsSel_'+key,st.unitsSel); drawUnits(); loadData(); }; });
      var baU=$('#bauUnits [data-unit-all]'), bnU=$('#bauUnits [data-unit-none]');
      if(baU) baU.onclick=function(){ st.unitsSel=null; lsSet('bauUnitsSel_'+key,null); drawUnits(); loadData(); };
      if(bnU) bnU.onclick=function(){ st.unitsSel=[]; lsSet('bauUnitsSel_'+key,[]); drawUnits(); loadData(); }; }
    if($('#bauUnitInfo')) $('#bauUnitInfo').textContent=st.unitsSel?('unit tertentu dipilih: '+U.length+' unit masuk BA/export'):'semua unit hasil filter vendor/departemen masuk BA/export ('+U.length+' unit)';
    var show=cand.slice(0,240);
    if($('#bauChips')) $('#bauChips').innerHTML=show.map(function(u){ var v=String(u.owner||'-').trim().toUpperCase()||'-', d=bauDept(v,u.std);
      return auto?'<label class="bchip" title="'+esc(u.jenis||'')+'"><input type="checkbox" data-unit="'+esc(u.std)+'"'+(!st.unitsSel||st.unitsSel.indexOf(u.std)>=0?' checked':'')+'><small>'+esc(v)+(d!=='-'?' · '+esc(d):'')+'</small><b>'+esc(u.std)+'</b></label>'
        :'<span class="bchip" title="'+esc(u.jenis||'')+'"><small>'+esc(u.owner||'-')+'</small><b>'+esc(u.std)+'</b>'+(u._master?'':'<button data-x="'+esc(u.std)+'" title="Hapus">×</button>')+'</span>'; }).join('')
      +(show.length<cand.length?'<span class="bchip"><b>+'+(cand.length-show.length)+' unit, persempit pencarian</b></span>':'')
      ||'<div class="empty">'+(A.length?(q?'Unit tidak ketemu untuk pencarian ini.':'Pilih minimal 1 vendor/departemen.'):'Belum ada unit. Klik Monthly untuk upload template, atau tambah satu-satu.')+'</div>';
    if($('#bauChips')) $('#bauChips').querySelectorAll('[data-x]').forEach(function(x){ x.onclick=function(){ saveUnits((st.units||[]).filter(function(u){return u.std!==x.dataset.x;})); }; });
    if($('#bauChips')) $('#bauChips').querySelectorAll('[data-unit]').forEach(function(x){ x.onchange=function(){ var cur=st.unitsSel?st.unitsSel.slice():base.map(function(u){return u.std;});
      if(x.checked){ if(cur.indexOf(x.dataset.unit)<0) cur.push(x.dataset.unit); } else cur=cur.filter(function(z){return z!==x.dataset.unit;});
      st.unitsSel=cur; lsSet('bauUnitsSel_'+key,st.unitsSel); drawUnits(); loadData(); }; }); Object.keys(ddKeep).forEach(function(id){ var d=document.getElementById(id),pn=d&&d.querySelector('.bau-dd-panel'); if(pn) pn.scrollTop=ddKeep[id]; });
    if(ddFocus){ var f=document.querySelector('input['+ddFocus.a+'="'+String(ddFocus.v).replace(/["\\]/g,'')+'"]'); if(f&&document.activeElement!==f) f.focus({preventScroll:true}); }
    if(st.onFilterChange) st.onFilterChange(); };
  var drawBad=function(){ if(!st.bad.length){ $('#bauBad').innerHTML=''; return; }
    $('#bauBad').innerHTML='<div class="bau-bad"><b>Kode belum sesuai unit standar presisi</b>'+st.bad.map(function(x,i){
      return '<div class="bb-r"><span class="mono">'+esc(x.code)+'</span><span class="mu">'+esc(x.owner||'')+'</span><select data-i="'+i+'">'+(x.recs.length?x.recs.map(function(r){return '<option value="'+esc(r.std)+'">'+esc(r.std)+' · '+esc(r.jenis||'')+' · '+esc(r.owner||'')+'</option>';}).join(''):'<option value="">tidak ada rekomendasi</option>')+'</select>'+
        '<button class="btn sm" data-ok="'+i+'"'+(x.recs.length?'':' disabled')+'>Ganti</button><button class="btn ghost sm" data-no="'+i+'">Lewati</button></div>'; }).join('')+'</div>';
    $('#bauBad').querySelectorAll('[data-ok]').forEach(function(x){ x.onclick=function(){ var i=+x.dataset.ok, s=$('#bauBad select[data-i="'+i+'"]').value, o=st.bad[i]; st.bad.splice(i,1); drawBad(); check([{code:s,owner:o.owner}]); }; });
    $('#bauBad').querySelectorAll('[data-no]').forEach(function(x){ x.onclick=function(){ st.bad.splice(+x.dataset.no,1); drawBad(); }; }); };
  var loadData=function(){ var seq=(st._seq=(st._seq||0)+1), U=UF(); if(!U.length){ st.T=bauBuild(st.mode,[],{grid:{}},st.rng[0],st.rng[1]); drawKpis(); if($('#bauSummary')) $('#bauSummary').innerHTML=st.mode==='SARANA'?bauSummaryTable([]):bauSummaryUnitTable([]); $('#bauTbl').innerHTML=bauTable(st.T); return; }
    st.T=null; drawKpis(); if($('#bauSummary')) $('#bauSummary').innerHTML='<div class="empty">Memuat data vendor terpilih…</div>';
    $('#bauTbl').innerHTML='<div class="empty">Memuat data SS6 & SAP…</div>';
    runC('apiBaData',S.token,U.map(function(u){return u.std;}),st.rng[0],st.rng[1],st.mode).then(function(R){ if(bauKey()!==key||seq!==st._seq) return;
      st.T=bauBuild(st.mode,U,R,st.rng[0],st.rng[1]); drawKpis(); if($('#bauSummary')) $('#bauSummary').innerHTML=st.mode==='SARANA'?bauSummaryTable(st.T.summary):bauSummaryUnitTable(st.T.summary); $('#bauTbl').innerHTML=bauTable(st.T); }).catch(function(e){ if(seq===st._seq) fail(e); }); };
  var loadDocs=function(){ runC('apiBaDocs',S.token,key).then(function(L){ if(bauKey()!==key) return; L=L.filter(function(d){ return !st.vendors||!d.owner||String(d.owner).split(',').map(function(x){return x.trim().toUpperCase();}).some(function(v){return st.vendors.indexOf(v)>=0;}); }); st.docs=L;
    $('#bauDocs').innerHTML='<table class="dense"><thead><tr><th>Nomor</th><th>Mode</th><th>Vendor</th><th>Periode</th><th>Dibuat</th><th>Revisi</th><th>Terakhir edit</th><th></th></tr></thead><tbody>'+
      (L.map(function(d,i){ var e=(d.edits||[])[d.edits?d.edits.length-1:0]; return '<tr><td class="mono"><b>'+esc(d.nomor)+'</b></td><td class="c">'+esc(BAU_LBL[d.mode]||d.mode)+'</td>'+'<td>'+esc(d.owner||'Semua')+'</td><td>'+fdate(d.from)+' – '+fdate(d.to)+'</td><td>'+esc(d.createdBy)+'<br><small class="mu">'+esc(d.createdAt)+'</small></td>'+
        '<td class="c">'+(d.rev?'<span class="chip warn">REV-'+d.rev+'</span>':'<span class="chip ok">ASLI</span>')+'</td><td>'+(e?esc(e.pengganti)+' · '+esc(e.alasan)+'<br><small class="mu">diketahui '+esc(e.gl)+' · '+esc(e.at)+'</small>':'<span class="mu">-</span>')+'</td>'+
        '<td class="c nowrap"><button class="btn sm" data-p="'+i+'">🖨 Print</button> <button class="btn ghost sm" data-e="'+i+'">Edit</button></td></tr>'; }).join('')||'<tr><td colspan="8" class="empty">Belum ada BA tersimpan</td></tr>')+'</tbody></table>';
    $('#bauDocs').querySelectorAll('[data-p]').forEach(function(x){ x.onclick=function(){ bauPrint(L[+x.dataset.p]); }; });
    $('#bauDocs').querySelectorAll('[data-e]').forEach(function(x){ x.onclick=function(){ bauEdit1(L[+x.dataset.e],function(){ rcClear(); loadDocs(); }); }; });
  }).catch(fail); };
  st.reloadDocs=loadDocs;
  if(!auto) loadMaster().then(function(M){ if(bauKey()!==key) return; var seen={}, seenU={};
    st.masterUnits=M.filter(function(r){ var std=String(r[5]||'').trim(), ow=String(r[2]||'').trim().toUpperCase();
      if(!std||!ow||ow==='-'||seenU[std]||r[9]===false||!bauUnitKind(r,false)) return false; seenU[std]=1; return true; })
      .map(function(r){ return {owner:String(r[2]).trim().toUpperCase(),code:r[5],std:r[5],jenis:r[1],kat:String(r[7]||'').toUpperCase()==='A2B'||String(r[7]||'').toUpperCase()==='A2S'?String(r[7]).toUpperCase():String(r[8]||'').toUpperCase()==='A2B'||String(r[8]||'').toUpperCase()==='A2S'?String(r[8]).toUpperCase():String(r[1]||'').toUpperCase(),_master:1}; });
    var availV={}; st.masterUnits.forEach(function(u){availV[u.owner]=1;}); if(!st.vendors||!st.vendors.some(function(v){return availV[v];})){ st.vendors=['PPA']; lsSet('bauVendors_'+key,st.vendors); }
    if(st.units){ drawUnits(); loadData(); }
    if($('#dlStd')) $('#dlStd').innerHTML=M.filter(function(r){ var k=r[5]; if(!k||seen[k]||!bauUnitKind(r,false)) return false; seen[k]=1; return true; }).map(function(r){ return '<option value="'+esc(r[5])+'">'+esc(r[2]||'')+' · '+esc(r[1]||'')+'</option>'; }).join('');
    if($('#bauCode')) $('#bauCode').oninput=function(){ var v=this.value.trim().toUpperCase(), m=M.filter(function(r){return String(r[5]).toUpperCase()===v;})[0]; if(m&&!$('#bauOwn').value) $('#bauOwn').value=m[2]||''; }; }).catch(function(){});
  if(!auto&&$('#bauCode')){
  $('#bauCode').onkeydown=function(e){ if(e.key==='Enter') $('#bauAdd').click(); };
  $('#bauAdd').onclick=function(){ var c=$('#bauCode').value.trim(); if(!c){ $('#bauCode').focus(); return; } check([{code:c,owner:$('#bauOwn').value.trim()}]).then(function(){ $('#bauCode').value=''; }); };
  }
  if($('#bauExport')) $('#bauExport').onclick=function(){ if(!UF().length){ toast(auto?'Pilih minimal 1 vendor/departemen/unit':'Pilih minimal 1 vendor/unit'); return; } if(auto) bauExportSarana(st); else bauExportUnit(st); };
  $('#bauSave').onclick=function(){ if(!st.T||!UF().length){ toast((st.units||[]).length?(auto?'Pilih minimal 1 vendor/departemen/unit':'Pilih minimal 1 vendor/unit'):'Tambah unit dulu'); return; } bauSaveDlg(key,st); };
  var src=loadMaster().then(function(M){ var seen={}; return M.filter(function(r){ var std=String(r[5]||'').trim(), ow=String(r[2]||'').trim().toUpperCase();
      if(!std||!ow||ow==='-'||seen[std]||r[9]===false||!bauUnitKind(r,auto)) return false; seen[std]=1; return true; })
      .map(function(r){ return {owner:String(r[2]||'-').trim().toUpperCase()||'-',code:r[5],std:r[5],jenis:r[1],kat:auto?String(r[1]||'').toUpperCase():(String(r[7]||'').toUpperCase()==='A2B'||String(r[7]||'').toUpperCase()==='A2S'?String(r[7]).toUpperCase():String(r[8]||'').toUpperCase()==='A2B'||String(r[8]||'').toUpperCase()==='A2S'?String(r[8]).toUpperCase():String(r[1]||'').toUpperCase()),_master:auto?0:1}; }).sort(function(a,b){return a.std.localeCompare(b.std,undefined,{numeric:true});}); });
  src.then(function(u){ if(bauKey()!==key) return; st.units=u; if(!auto&&(!st.vendors||!st.vendors.some(function(v){return u.some(function(x){return x.owner===v;});}))) st.vendors=['PPA']; drawUnits(); drawBad(); loadData(); }).catch(fail);
  loadDocs();
}
function bauUpDlg(key,done){
  modal('UNIT · '+esc(key),
    '<div class="tf"><div class="bau-up"><button type="button" id="buDl"><span>'+BAU_IC.dl+'</span><b>Download template</b><small>NO · OWNER · CODE UNIT</small></button>'+
    '<label id="buUp"><span>'+BAU_IC.up+'</span><b>Upload unit</b><small>file .xlsx dari template</small><input type="file" id="buFile" accept=".xlsx,.xls,.csv" hidden></label></div>'+
    '<div class="hint">Kode yang belum sesuai master presisi muncul dengan rekomendasi.</div></div>',
    '<button class="btn ghost" data-close>Lewati</button>');
  $('#modalRoot .modal').classList.add('m-sm');
  $('#buDl').onclick=function(){ var ws=XLSX.utils.aoa_to_sheet([['NO','OWNER','CODE UNIT'],[1,'PPA','LV-BTN-001']]), wb=XLSX.utils.book_new(); ws['!cols']=[{wch:6},{wch:16},{wch:22}]; XLSX.utils.book_append_sheet(wb,ws,'UNIT'); XLSX.writeFile(wb,'TEMPLATE_UNIT_BA_'+key.replace(/[^A-Z0-9]+/gi,'_')+'.xlsx'); };
  $('#buFile').onchange=function(){ var f=this.files[0]; this.value=''; if(!f) return; var fr=new FileReader();
    fr.onload=function(e){ try{ var wb=XLSX.read(new Uint8Array(e.target.result),{type:'array'}), R=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{defval:'',raw:false});
      var rows=R.map(function(r){ var o={}; Object.keys(r).forEach(function(k){ var n=k.toUpperCase().replace(/[^A-Z]/g,''); if(/^(CODEUNIT|KODEUNIT|UNIT|NOLAMBUNG|NORLAM|KODE|CODE)$/.test(n)) o.code=String(r[k]).trim(); if(n==='OWNER') o.owner=String(r[k]).trim(); }); return o; }).filter(function(o){return o.code;});
      if(!rows.length) throw new Error('Kolom CODE UNIT tidak ditemukan / kosong'); closeModal(); done(rows); }catch(err){ toast('⚠ '+err.message,5000); } };
    fr.readAsArrayBuffer(f); };
}
function bauDocList(key,boxSel){
  return runC('apiBaDocs',S.token,key).then(function(L){ var box=$(boxSel); if(!box) return;
    box.innerHTML='<table class="dense"><thead><tr><th>Nomor</th><th>Periode</th><th>Dibuat</th><th>Revisi</th><th>Terakhir edit</th><th></th></tr></thead><tbody>'+
      (L.map(function(d,i){ var e=(d.edits||[])[d.edits?d.edits.length-1:0]; return '<tr><td class="mono"><b>'+esc(d.nomor)+'</b></td><td>'+fdate(d.from)+' – '+fdate(d.to)+'</td><td>'+esc(d.createdBy)+'<br><small class="mu">'+esc(d.createdAt)+'</small></td>'+
        '<td class="c">'+(d.rev?'<span class="chip warn">REV-'+d.rev+'</span>':'<span class="chip ok">ASLI</span>')+'</td><td>'+(e?esc(e.pengganti)+' · '+esc(e.alasan)+'<br><small class="mu">diketahui '+esc(e.gl)+' · '+esc(e.at)+'</small>':'<span class="mu">-</span>')+'</td>'+
        '<td class="c nowrap"><button class="btn sm" data-p="'+i+'">🖨 Print</button> <button class="btn ghost sm" data-e="'+i+'">Edit</button></td></tr>'; }).join('')||'<tr><td colspan="6" class="empty">Belum ada BA tersimpan</td></tr>')+'</tbody></table>';
    box.querySelectorAll('[data-p]').forEach(function(x){ x.onclick=function(){ bauPrint(L[+x.dataset.p]); }; });
    box.querySelectorAll('[data-e]').forEach(function(x){ x.onclick=function(){ bauEdit1(L[+x.dataset.e],function(){ rcClear(); bauDocList(key,boxSel); }); }; });
  }).catch(fail); }
function bauSigH(sg,gl){ var lab=['Dibuat oleh','Diketahui oleh (GL)','Disetujui oleh (Sect. Head)'];
  return '<datalist id="dlBaSig">'+(gl||[]).map(function(g){return '<option value="'+esc(g.nama)+'">'+esc(g.jabatan||'')+'</option>';}).join('')+'</datalist>'+
    lab.map(function(l,i){ return '<div class="tf-g2 u-mb10">'+fldH('bsN'+i,l,sg[i][0],{list:'dlBaSig'})+fldH('bsJ'+i,'Jabatan',sg[i][1])+'</div>'; }).join(''); }
function bauSigRead(){ return [0,1,2].map(function(i){ return [$('#bsN'+i).value.trim(),$('#bsJ'+i).value.trim()]; }); }
function bauGl(){ return F.gl?Promise.resolve(F.gl):runC('apiGlList',S.token).then(function(g){ var seen={}; F.gl=(g||[]).filter(function(x){ var n=namaNorm(typeof x==='string'?x:(x.nama||x.name||'')); if(!n||seen[n]) return false; seen[n]=1; return true; }); return F.gl; }).catch(function(){return [];}); }
function bauSaveDlg(key,st){
  if(st.mode==='SARANA'&&st.vendors&&st.vendors.length&&st.T&&st.T.rows.some(function(r){return st.vendors.indexOf(String(r.vendor||'').trim().toUpperCase())<0;})){ toast('Data belum sesuai vendor terpilih, tunggu muat ulang selesai'); return; }
  bauGl().then(function(gl){
    var sg=lsGet('baSig')||[[S.user.name,'Admin Fuel'],['Ahmad Zaenal Muntaha','Group Leader Fuel'],['Bayu Setiawan','Act. Sect. Head SCM-Fuel']];
    modal('SIMPAN BERITA ACARA',
      '<div class="tf"><div class="tk-info"><span>'+esc(key)+'</span><span>'+(st.mode==='SARANA'?'Daily · portrait':st.mode==='FLOWMETER'?'Portrait':'Monthly · landscape')+'</span>'+(st.vendors&&st.vendors.length?'<span>Vendor '+esc(st.vendors.join(', '))+'</span>':st.owner?'<span>Owner '+esc(st.owner)+'</span>':'')+(st.mode==='SARANA'&&st.vendors&&st.vendors.indexOf('PPA')>=0&&st.depts&&st.depts.length&&st.depts.length<9?'<span>Departemen PPA '+esc(st.depts.join(', '))+'</span>':'')+(st.unitsSel&&st.unitsSel.length?'<span>'+st.unitsSel.length+' unit tertentu</span>':'')+'<span>'+fdate(st.rng[0])+' – '+fdate(st.rng[1])+'</span></div>'+
      (st.T.nred?'<div class="an-w u-m0010">⚠ '+st.T.nred+' '+(st.mode==='SARANA'?'transaksi':'unit')+' masih merah (SAP belum presisi). Tetap bisa disimpan.</div>':'')+
      '<div class="tf-sec"><div class="tf-lb">Penandatangan</div>'+bauSigH(sg,gl)+'</div><div class="hint">Nomor BA otomatis. Isi BA tidak ikut berubah bila data SS6/SAP berubah; ubah lewat Edit.</div></div>',
      '<button class="btn ghost" data-close>Batal</button><span class="sp"></span><button class="btn" id="bsGo">Simpan BA</button>');
    $('#modalRoot .modal').classList.add('m-sm');
    $('#bsGo').onclick=function(){ var b=this, sgn=bauSigRead(); if(sgn.some(function(x){return !x[0];})){ toast('Nama penandatangan wajib diisi'); return; } lsSet('baSig',sgn); b.disabled=true;
      var doc=Object.assign({key:key,mode:st.mode,from:st.rng[0],to:st.rng[1],sg:sgn,table:st.T,owner:(st.vendors&&st.vendors.length?st.vendors.join(', '):st.owner||'')},bauText(st.mode,st.T,st.rng[0],st.rng[1]));
      if(st.vendors&&st.vendors.length) doc.perihal+=' · VENDOR '+st.vendors.join(', '); else if(st.owner) doc.perihal+=' · OWNER '+st.owner;
      if(st.mode==='SARANA'&&st.vendors&&st.vendors.indexOf('PPA')>=0&&st.depts&&st.depts.length&&st.depts.length<9) doc.perihal+=' · DEPARTEMEN PPA '+st.depts.join(', ').toUpperCase();
      if(st.unitsSel&&st.unitsSel.length) doc.perihal+=' · '+st.unitsSel.length+' UNIT TERTENTU';
      run('apiBaDocSave',S.token,doc,null).then(function(d){ toast('BA '+d.nomor+' tersimpan');
        modal('BA TERSIMPAN','<div class="tf"><div class="bau-done"><small>Nomor</small><b>'+esc(d.nomor)+'</b><span>'+esc(key)+' · '+fdate(d.from)+' – '+fdate(d.to)+'</span></div></div>',
          '<button class="btn ghost" data-close>Tutup</button><span class="sp"></span><button class="btn" id="bdP">🖨 Print sekarang</button>');
        $('#modalRoot .modal').classList.add('m-sm'); $('#bdP').onclick=function(){ closeModal(); bauPrint(d); };
        rcClear(); if(st.reloadDocs) st.reloadDocs(); }).catch(function(e){ b.disabled=false; fail(e); }); };
  });
}
/* ---- edit BA: langkah 1 data pengganti, langkah 2 isi & tabel ---- */
function bauEdit1(doc,after){
  bauGl().then(function(gl){
    modal('EDIT BA · '+esc(doc.nomor),
      '<div class="tf"><div class="tk-info"><span>'+esc(doc.key)+'</span><span>'+(doc.rev?'REV-'+doc.rev:'ASLI')+'</span><span>'+fdate(doc.from)+' – '+fdate(doc.to)+'</span></div>'+
      '<div class="tf-sec"><div class="tf-lb">Langkah 1 · Data perubahan</div>'+fldH('beP','Nama pengganti (yang mengubah)',S.user.name)+
      '<div class="field mt"><label for="beA">Alasan diganti</label><textarea id="beA" rows="2" placeholder="contoh: SAP sudah diinput, angka tgl 5 diperbarui"></textarea></div>'+
      '<div class="field mt"><label for="beG">Diketahui oleh (GL)</label>'+(gl.length?'<select id="beG"><option value="">— pilih GL —</option>'+gl.map(function(g){return '<option value="'+esc(g.nama)+'">'+esc(g.nama)+(g.jabatan?' · '+esc(g.jabatan):'')+'</option>';}).join('')+'</select>':'<input id="beG" placeholder="nama GL">')+'</div></div></div>',
      '<button class="btn ghost" data-close>Batal</button><span class="sp"></span><button class="btn" id="beNext">Selanjutnya →</button>');
    $('#modalRoot .modal').classList.add('m-sm');
    $('#beNext').onclick=function(){ var ed={pengganti:$('#beP').value.trim(),alasan:$('#beA').value.trim(),gl:$('#beG').value.trim()};
      if(!ed.pengganti||!ed.alasan||!ed.gl){ toast('Isi nama pengganti, alasan, dan GL'); return; } bauEdit2(doc,ed,after); };
  });
}
function bauEdit2(doc,ed,after){
  var T=JSON.parse(JSON.stringify(doc.table)), d=doc;
  modal('EDIT BA · '+esc(doc.nomor)+' · langkah 2',
    '<div class="tf"><div class="tf-sec"><div class="tf-lb">Isi Berita Acara</div><div class="tf-g2">'+fldH('b2J','Judul',d.judul)+fldH('b2P','Perihal',d.perihal)+'</div>'+
      '<div class="tf-g3 mt">'+fldH('b2T','Tempat',d.tempat)+fldH('b2K','Kota',d.kota)+fldH('b2D','Tanggal BA',d.tgl,{type:'date'})+'</div>'+
      '<div class="field mt"><label for="b2I">Paragraf pembuka</label><textarea id="b2I" rows="3">'+esc(d.intro)+'</textarea></div>'+
      '<div class="field mt"><label for="b2C">Paragraf penutup</label><textarea id="b2C" rows="2">'+esc(d.penutup)+'</textarea></div></div>'+
    '<div class="tf-sec"><div class="tf-lb">Tabel <span class="mu u-plain">· klik sel untuk edit</span></div><div class="tbl-wrap bau-ed" id="b2Tbl">'+bauTable(T,true)+'</div></div>'+
    '<div class="tf-sec"><div class="tf-lb">Penandatangan</div>'+bauSigH(d.sg||[['',''],['',''],['','']],F.gl)+'</div>'+
    '<div class="hint">Diganti oleh <b>'+esc(ed.pengganti)+'</b> · alasan: '+esc(ed.alasan)+' · diketahui <b>'+esc(ed.gl)+'</b></div></div>',
    '<button class="btn ghost" id="b2Back">← Kembali</button><span class="sp"></span><button class="btn" id="b2Save">Simpan perubahan</button>');
  $('#modalRoot .modal').classList.add('m-lg');
  $('#b2Back').onclick=function(){ bauEdit1(doc,after); };
  $('#b2Save').onclick=function(){ var b=this, num0=function(s){ var x=String(s).replace(/\./g,'').replace(',','.').trim(); return x===''||x==='-'?'':Number(x); };
    $('#b2Tbl').querySelectorAll('tbody tr[data-i]').forEach(function(tr){ var r=T.rows[+tr.dataset.i];
      tr.querySelectorAll('[data-f]').forEach(function(td){ var f=td.dataset.f, v=td.textContent.trim(); r[f]=(f==='vol'||f==='km')?num0(v):v; });
      tr.querySelectorAll('[data-j]').forEach(function(td){ var c=r.vals[+td.dataset.j], v=num0(td.textContent); if(c.v!==v){ c.v=v; c.edited=true; } }); });
    if(T.mode==='TABLE'){ $('#b2Tbl').querySelectorAll('tbody tr[data-i]').forEach(function(tr){ var r=T.rows[+tr.dataset.i]; tr.querySelectorAll('[data-c]').forEach(function(td){ r.c[+td.dataset.c]=td.textContent.trim(); }); });
      $('#b2Tbl').querySelectorAll('[data-fc]').forEach(function(td){ T.foot[+td.dataset.fc]=td.textContent.trim(); }); }
    else if(T.mode==='SARANA'){ T.total=T.rows.reduce(function(a,r){return a+(Number(r.vol)||0);},0); T.summary=bauSummary(T.rows); }
    else if(T.mode==='REKONSIL'){ T.dayTot=T.days.map(function(_,j){ return T.rows.reduce(function(a,r){return a+(Number(r.vals[j].v)||0);},0); }); T.rows.forEach(function(r){ r.total=r.vals.reduce(function(a,c){return a+(Number(c.v)||0);},0); }); T.total=T.dayTot.reduce(function(a,b){return a+b;},0); T.summary=bauSummaryUnit(T); T.totalSap=T.summary.reduce(function(a,r){return a+r.sap;},0); }
    var nd=Object.assign({},doc,{judul:$('#b2J').value,perihal:$('#b2P').value,tempat:$('#b2T').value,kota:$('#b2K').value,tgl:$('#b2D').value,intro:$('#b2I').value,penutup:$('#b2C').value,sg:bauSigRead(),table:T});
    b.disabled=true;
    run('apiBaDocSave',S.token,nd,ed).then(function(x){ closeModal(); toast('BA '+x.nomor+' tersimpan (REV-'+x.rev+')'); if(after) after(x); }).catch(function(e){ b.disabled=false; fail(e); }); };
}
/* ---- print BA: REKONSIL = A4 landscape, SARANA = A4 portrait ---- */
function bauPrint(doc){
  var w=window.open('','_blank'); if(!w){ toast('Pop-up diblokir browser. Izinkan pop-up untuk situs ini.',6000); return; }
  w.document.write('<p style="font-family:Arial;padding:40px;color:#555">Menyiapkan Berita Acara…</p>');
  run('apiBaNomor',S.token,'BADOC|'+doc.id,doc.from,doc.to).then(function(r){
    w.document.open(); w.document.write(bauHtml(doc,r.n)); w.document.close();
    baPrintWin(w);
  }).catch(function(e){ w.close(); fail(e); });
}
function bauHtml(doc,n){
  var T=doc.table, land=T.mode==='REKONSIL', PW=land?297:210, PH=land?210:297, tg=new Date((doc.tgl||new Date().toISOString().slice(0,10))+'T00:00:00'), now=new Date();
  var nv=function(v){ return v===''||v==null?'':n0(v); };
  var head, rowH, foot;
  if(T.mode==='TABLE'){ var cl=function(j){ var a=T.cols[j].a; return a==='r'?' class="r"':a==='l'?' class="l"':''; };
    /* kolom ngepres isi: bobot dari teks terpanjang tiap kolom, bukan
       huruf diperkecil; header ikut dihitung, dibatasi supaya satu kolom
       panjang tidak menelan halaman. */
    var colW=T.cols.map(function(c,j){ var m=String(c.h).length;
      T.rows.forEach(function(r){ m=Math.max(m,String((r.c||[])[j]==null?'':r.c[j]).length); });
      if(T.foot) m=Math.max(m,String(T.foot[j]==null?'':T.foot[j]).length);
      return Math.min(30,Math.max(/^no\.?$/i.test(String(c.h))?4:8,m+2)); }); var colTot=colW.reduce(function(a,b){return a+b;},0);
    head='<table class="dt"><colgroup>'+colW.map(function(w){return '<col style="width:'+(w*100/colTot).toFixed(1)+'">';}).join('')+'</colgroup><thead><tr>'+T.cols.map(function(c){return '<th>'+esc(c.h).toUpperCase()+'</th>';}).join('')+'</tr></thead><tbody>';
    rowH=function(r){ return '<tr'+(r.red?' class="rdr"':'')+'>'+r.c.map(function(v,j){ return '<td'+cl(j)+'>'+esc(v)+'</td>'; }).join('')+'</tr>'; };
    foot=T.foot?'<tr class="tot">'+T.foot.map(function(v,j){ return '<td'+cl(j)+'>'+esc(v)+'</td>'; }).join('')+'</tr>':'';
  } else if(land){
    head='<table class="dt g"><colgroup><col style="width:3%"><col style="width:7%"><col style="width:12%">'+T.days.map(function(){return '<col style="width:'+(71/Math.max(1,T.days.length)).toFixed(2)+'">';}).join('')+'<col style="width:7%"></colgroup><thead><tr><th>NO</th><th>VENDOR</th><th>CODE UNIT</th>'+T.days.map(function(d){return '<th>'+(+d.slice(8,10))+'</th>';}).join('')+'<th>TOTAL</th></tr></thead><tbody>';
    rowH=function(r,i){ return '<tr><td>'+(i+1)+'</td><td class="l">'+esc(r.owner)+'</td><td class="l'+(r.red?' rd':'')+'"><b>'+esc(r.code)+'</b></td>'+r.vals.map(function(c){return '<td class="r'+(c.red?' rd':'')+'">'+nv(c.v)+'</td>';}).join('')+'<td class="r'+(r.red?' rd':'')+'"><b>'+(r.total?n0(r.total):'-')+'</b></td></tr>'; };
    foot='<tr class="tot"><td colspan="3">TOTAL</td>'+T.dayTot.map(function(v){return '<td class="r">'+(v?n0(v):'-')+'</td>';}).join('')+'<td class="r">'+n0(T.total)+'</td></tr>';
  } else {
    var adaPPA=T.rows.some(function(r){return String(r.vendor||doc.owner||'').trim().toUpperCase()==='PPA';});
    head='<table class="dt"><colgroup><col style="width:5%"><col style="width:9%">'+(adaPPA?'<col style="width:11%">':'')+'<col style="width:'+(adaPPA?11:13)+'%"><col style="width:'+(adaPPA?17:19)+'%"><col style="width:11%"><col style="width:'+(adaPPA?13:15)+'%"><col style="width:11%"><col style="width:7%"></colgroup><thead><tr><th>NO</th><th>VENDOR</th>'+(adaPPA?'<th>DEPARTEMEN</th>':'')+'<th>TANGGAL</th><th>UNIT</th><th>FUEL (Liter)</th><th>KM UNIT</th><th>KM</th><th>SHIFT</th></tr></thead><tbody>';
    rowH=function(r,i){ var c=r.red?' class="rd"':''; return '<tr><td>'+(i+1)+'</td><td'+c+'>'+esc(r.vendor||doc.owner||'-')+'</td>'+(adaPPA?'<td'+c+'>'+esc(r.dept||bauDept(r.vendor||doc.owner,r.unit))+'</td>':'')+'<td'+c+'>'+esc(/^\d{4}-/.test(r.d)?baKey(r.d,'/'):r.d)+'</td><td'+c+'>'+esc(r.unit)+'</td><td class="r'+(r.red?' rd':'')+'">'+nv(r.vol)+'</td><td'+c+'>'+esc(r.kmu)+'</td><td'+c+'>'+esc(r.km)+'</td><td'+c+'>'+esc(r.shift)+'</td></tr>'; };
    foot='<tr class="tot"><td colspan="'+(adaPPA?5:4)+'">TOTAL</td><td class="r">'+n0(T.total)+'</td><td colspan="3"></td></tr>';
  }
  var intro='<h1>'+esc(doc.judul)+'</h1><h2>NO: '+esc(doc.nomor)+'</h2><table class="meta"><tr><td>Perihal</td><td>: '+esc(doc.perihal)+'</td></tr><tr><td>Tempat</td><td>: '+esc(doc.tempat)+'</td></tr></table><p class="in">'+esc(doc.intro)+'</p>';
  var sg=doc.sg||[], closing='<div class="close"><p>'+esc(doc.penutup)+'</p><div class="dt-r">'+esc(doc.kota||'Tanah Bumbu')+', '+baTgl(tg)+'</div>'+
    '<table class="sg"><tr><td>Dibuat Oleh,</td><td>Diketahui Oleh,</td><td>Disetujui Oleh,</td></tr><tr><td class="sp"></td><td class="sp"></td><td class="sp"></td></tr>'+
    '<tr>'+[0,1,2].map(function(i){return '<td><div class="nm">'+esc((sg[i]||[])[0]||'')+'</div></td>';}).join('')+'</tr><tr>'+[0,1,2].map(function(i){return '<td>'+esc((sg[i]||[])[1]||'')+'</td>';}).join('')+'</tr></table></div>';
  var TOP=land?38:40, BOT=land?40:37, SIDE=land?14:18, CAP=PH-TOP-BOT-4, H_INTRO=land?38:48, H_TH=land?6.5:8, H_ROW=land?4.8:6.4, H_TOT=land?5.2:6.8, H_CLOSE=land?44:54; /* ba-penutup: intro/penutup nyata (dulu 57/64 -> TOTAL di atas, penutup halaman 2, ruang kosong besar) */
  var pages=[], cur=intro, used=H_INTRO, inT=false, list=T.rows;
  var np=function(){ if(inT){ cur+='</tbody></table>'; inT=false; } pages.push(cur); cur=''; used=0; };
  var addTable=function(rows,hd,rh,ft){ rows.forEach(function(r,i){ if(used+(inT?0:H_TH+2)+H_ROW>CAP) np(); if(!inT){ cur+=hd; used+=H_TH+2; inT=true; } cur+=rh(r,i); used+=H_ROW; });
    if(used+(inT?0:H_TH+2)+H_TOT>CAP) np(); if(!inT){ cur+=hd; used+=H_TH+2; inT=true; } cur+=ft+'</tbody></table>'; inT=false; used+=H_TOT; };
  var secHead=function(t,n){ if(used+7.5+H_TH+2+(n?H_ROW:H_TOT)>CAP) np(); cur+='<h3 class="sec">'+t+'</h3>'; used+=7.5; };
  var isSarana=T.mode==='SARANA'&&(doc.key==='MONITORING SARANA'||T.summary);
  if(isSarana){
    var sum=bauSummary(T.rows.map(function(r){ return Object.assign({},r,{vendor:r.vendor||doc.owner||'-'}); }));
    var adaPPAS=sum.some(function(r){return String(r.vendor||'').trim().toUpperCase()==='PPA';});
    var sHead='<table class="dt"><colgroup><col style="width:5%"><col style="width:9%">'+(adaPPAS?'<col style="width:11%">':'')+'<col style="width:'+(adaPPAS?15:17)+'%"><col style="width:6%"><col style="width:11%"><col style="width:11%"><col style="width:10%"><col style="width:10%"><col style="width:10%"><col style="width:9%"></colgroup><thead><tr><th>NO</th><th>VENDOR</th>'+(adaPPAS?'<th>DEPARTEMEN</th>':'')+'<th>UNIT</th><th>TRX</th><th>KM AWAL</th><th>KM AKHIR</th><th>TOTAL KM</th><th>TOTAL LITER</th><th>LITER HITUNG</th><th>KM/LITER</th></tr></thead><tbody>';
    var sRow=function(r,i){ return '<tr><td>'+(i+1)+'</td><td>'+esc(r.vendor)+'</td>'+(adaPPAS?'<td>'+esc(r.dept||bauDept(r.vendor,r.unit))+'</td>':'')+'<td><b>'+esc(r.unit)+'</b></td><td class="r">'+n0(r.trx)+'</td><td class="r">'+(r.kmAwal==null?'-':n0(r.kmAwal))+'</td><td class="r">'+(r.kmAkhir==null?'-':n0(r.kmAkhir))+'</td><td class="r">'+n0(r.totalKm)+'</td><td class="r">'+n0(r.totalLiter)+'</td><td class="r">'+n0(r.literHitung)+'</td><td class="r"><b>'+bauKml(r.kml)+'</b></td></tr>'; };
    var sFoot='<tr class="tot"><td colspan="'+(adaPPAS?4:3)+'">TOTAL</td><td class="r">'+n0(sum.reduce(function(a,r){return a+r.trx;},0))+'</td><td colspan="2"></td><td class="r">'+n0(sum.reduce(function(a,r){return a+r.totalKm;},0))+'</td><td class="r">'+n0(sum.reduce(function(a,r){return a+r.totalLiter;},0))+'</td><td class="r">'+n0(sum.reduce(function(a,r){return a+r.literHitung;},0))+'</td><td></td></tr>';
    secHead('SUMMARY PERHITUNGAN KM/LITER',sum.length);
    addTable(sum,sHead,sRow,sFoot);
    secHead('DETAIL PENGISIAN',list.length);
  }
  if(T.mode==='REKONSIL'){
    list=T.rows.filter(bauUnitAdaIsi);
    var usum=bauSummaryUnit({rows:list});
    var uHead='<table class="dt"><colgroup><col style="width:5%"><col style="width:10%"><col style="width:18%"><col style="width:14%"><col style="width:14%"><col style="width:14%"><col style="width:10%"><col style="width:15%"></colgroup><thead><tr><th>NO</th><th>VENDOR</th><th>UNIT</th><th>TOTAL SS6 (LITER)</th><th>TOTAL SAP (LITER)</th><th>SELISIH SS6-SAP</th><th>HARI BEDA</th><th>STATUS</th></tr></thead><tbody>';
    var uRow=function(r,i){ var c=r.hariBeda?' class="rd"':''; return '<tr><td>'+(i+1)+'</td><td'+c+'>'+esc(r.vendor)+'</td><td'+c+'><b>'+esc(r.unit)+'</b></td><td class="r'+(r.hariBeda?' rd':'')+'">'+n0(r.ss6)+'</td><td class="r'+(r.hariBeda?' rd':'')+'">'+n0(r.sap)+'</td><td class="r'+(r.selisih?' rd':'')+'"><b>'+n0(r.selisih)+'</b></td><td class="r">'+n0(r.hariBeda)+'</td><td'+c+'>'+esc(r.status)+'</td></tr>'; };
    var uFoot='<tr class="tot"><td colspan="3">TOTAL</td><td class="r">'+n0(usum.reduce(function(a,r){return a+r.ss6;},0))+'</td><td class="r">'+n0(usum.reduce(function(a,r){return a+r.sap;},0))+'</td><td class="r">'+n0(usum.reduce(function(a,r){return a+r.selisih;},0))+'</td><td class="r">'+n0(usum.reduce(function(a,r){return a+r.hariBeda;},0))+'</td><td></td></tr>';
    secHead('SUMMARY PER UNIT · SS6 VS SAP',usum.length);
    addTable(usum,uHead,uRow,uFoot);
    secHead('DETAIL UNIT · SS6 PER TANGGAL',list.length);
  }
  addTable(list,head,rowH,foot);
  if(used+H_CLOSE>CAP) np(); cur+=closing; pages.push(cur);
  var last=(doc.edits||[])[doc.edits?doc.edits.length-1:0];
  var note=function(i){ return '<div class="nt"><span>PRINT-'+('00'+n).slice(-3)+(doc.rev?' · REV-'+doc.rev+(last?' ('+esc(last.pengganti)+', diketahui '+esc(last.gl)+')':''):'')+' · '+baKey(doc.from,'-')+' s/d '+baKey(doc.to,'-')+'</span><span>Hal '+(i+1)+'/'+pages.length+' · dicetak '+baTgl(now)+' '+p2(now.getHours())+':'+p2(now.getMinutes())+' · '+esc(S.user&&S.user.name||'')+'</span></div>'; };
  var fs=land?(T.days.length>25?6.6:7.4):T.mode==='TABLE'?(T.cols.length<=6?8.8:T.cols.length<=8?8.4:7.8):8.5;
  return '<!doctype html><html><head><meta charset="utf-8"><title>'+esc(doc.judul)+' '+esc(doc.nomor).replace(/\//g,'-')+'</title><style>'+
    '@page{size:A4 '+(land?'landscape':'portrait')+';margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0}body{font-family:Calibri,Carlito,"Segoe UI",Arial,sans-serif;font-size:'+(land?'10.5pt':'11pt')+';color:#111;-webkit-print-color-adjust:exact;print-color-adjust:exact}'+
    '.pg{position:relative;width:'+PW+'mm;height:'+(PH-0.5)+'mm;overflow:hidden;background:#fff;page-break-after:always;break-after:page}.pg:last-child{page-break-after:auto;break-after:auto}'+
    '.hd{position:absolute;top:0;left:0;width:'+PW+'mm;height:'+(TOP-3)+'mm;overflow:hidden}.hd img{width:'+PW+'mm;height:'+(TOP-3)+'mm;object-fit:contain;object-position:top center;display:block}'+
    '.ft{position:absolute;bottom:0;left:0;width:'+PW+'mm;height:'+(BOT-6)+'mm;overflow:hidden}.ft img{position:absolute;bottom:0;left:0;width:'+PW+'mm;height:'+(BOT-6)+'mm;object-fit:contain;object-position:bottom center;display:block}'+
    '.bd{position:absolute;top:'+TOP+'mm;left:'+SIDE+'mm;right:'+SIDE+'mm;bottom:'+BOT+'mm}'+
    '.nt{position:absolute;bottom:'+(BOT-5)+'mm;left:'+SIDE+'mm;right:'+SIDE+'mm;font-size:7pt;color:#777;display:flex;justify-content:space-between}'+
    'h3.sec{font-size:11pt;margin:6px 0 2px;color:#1F3B5E}h1{font-size:12pt;text-align:center;margin:0 auto;padding-bottom:3px;border-bottom:1.5px solid #111;display:table}h2{font-size:11pt;text-align:center;margin:4px 0 7px}'+
    '.meta{border-collapse:collapse}.meta td{padding:1px 0;font-weight:bold}.meta td:first-child{width:24mm}p{line-height:1.42;text-align:justify;margin:6px 0}p.in{text-indent:10mm}'+
    'table.dt thead{display:table-header-group}table.dt tr{break-inside:avoid;page-break-inside:avoid}.close{break-inside:avoid;page-break-inside:avoid}.close p{margin:3px 0}table.dt{width:100%;table-layout:fixed;border-collapse:collapse;font-size:'+fs+'pt;margin:3px 0 5px}table.dt th{border:1px solid #333;padding:2px 1px;background:#1F3B5E;color:#fff;height:'+H_TH+'mm;overflow:hidden}'+
    'table.dt td{border:1px solid #333;padding:0 2px;text-align:center;height:'+H_ROW+'mm;white-space:nowrap;overflow:hidden}table.dt td.r{text-align:right}table.dt td.l{text-align:left}'+
    'table.dt .rd,table.dt tr.rdr td{color:#C81E1E;font-weight:bold}table.dt tr.tot td{font-weight:bold;background:#E8ECF1}'+
    '.sg{width:100%;border-collapse:collapse}.sg td{text-align:center;width:33%;vertical-align:top;padding:1px 0}.sg .sp{height:'+(land?13:16)+'mm}.sg .nm{border-bottom:1px solid #111;margin:0 8mm;padding-bottom:1px;font-weight:bold}'+
    '.dt-r{text-align:right;margin:6px 0 2px}'+
    '@media screen{body{background:#7d8590;padding:16px 0}.pg{margin:0 auto 16px;box-shadow:0 2px 12px rgba(0,0,0,.35)}}'+
    '</style></head><body>'+pages.map(function(c,i){ return '<div class="pg"><div class="hd"><img src="'+BA_LH.h+'"></div><div class="bd">'+c+'</div>'+note(i)+'<div class="ft"><img src="'+BA_LH.f+'"></div></div>'; }).join('')+'</body></html>';
}

/* ---------- Presisi Flowmeter ---------- */
function pgPFM(){
  var el=$('#page'); el.onclick=null;
  var rg=F.pfRng||[fuMonth()+'-01',fuToday()];
  var KEY='PRESISI FLOWMETER', st={mode:'FLOWMETER',rng:rg,T:null,units:[1]};
  el.innerHTML=pageH('Presisi flowmeter','Berita Acara: qty flowmeter FT dibanding SS6 dan SAP',baSelHtml()+'<span class="rng"><input type="date" id="pfA" value="'+rg[0]+'"><span>s/d</span><input type="date" id="pfB" value="'+rg[1]+'"></span>'+(S.mode==='GENERAL'?'<button class="btn-add" id="pfSave"><i>'+BAU_IC.save+'</i>Simpan BA</button>':''))+
    '<div class="card tc'+tcCls('pf')+'"><h3><span>Flowmeter vs SS6 &amp; SAP · '+fdate(rg[0])+' – '+fdate(rg[1])+'</span><span class="tools">'+tcBtn('pf')+'</span></h3><div class="tbl-wrap u-hnone" id="pfTbl"><div class="empty">Memuat…</div></div></div>'+
    '<div class="card"><h3><span>BA tersimpan</span></h3><div class="tbl-wrap" id="pfDocs"><div class="empty">Memuat…</div></div></div>';
  st.reloadDocs=function(){ bauDocList(KEY,'#pfDocs'); }; st.reloadDocs();
  if($('#pfSave')) $('#pfSave').onclick=function(){ if(!st.T){ toast('Tunggu data selesai dimuat'); return; } bauSaveDlg(KEY,st); };
  var ch=function(){var a=$('#pfA').value,b=$('#pfB').value||a; if(!a) return; if(b<a) b=a; F.pfRng=[a,b]; pgPFM();};
  $('#pfA').onchange=ch; $('#pfB').onchange=ch; baSelBind();
  runC('apiFuelFlowRange',S.token,rg[0],rg[1]).then(function(R){
    var T={q:0,g:0,s:0,a:0}, sm=function(d){return d?'<small class="pf-d">'+fdate(d).replace(/^\w+, /,'')+'</small>':'';};
    var h=R.rows.map(function(r,i){ var net=r.qtyFlow===''?'':r.qtyFlow-r.ground; if(net!==''){T.q+=r.qtyFlow;T.g+=r.ground;} T.s+=r.ss6; T.a+=r.sap;
      return '<tr'+(r.aktif?'':' class="off"')+'><td class="c">'+(i+1)+'</td><td><b>'+esc(r.ft)+'</b></td><td class="r num">'+flowTampil(r,r.flowAwal)+(fs10Row(r)?'':sm(r.dAwal))+'</td><td class="r num">'+flowTampil(r,r.flowAkhir)+(fs10Row(r)?'':sm(r.dAkhir))+'</td>'+
        '<td class="r num"><b>'+fn0(r.qtyFlow)+'</b></td><td class="r num">'+fn0(r.ground||'')+'</td><td class="r num">'+n0(r.ss6)+'</td><td class="r num">'+n0(r.sap)+'</td>'+
        '<td class="r">'+(net===''?'<span class="mu">-</span>':dev(net-r.ss6))+'</td><td class="r">'+(net===''?'<span class="mu">-</span>':dev(net-r.sap))+'</td></tr>'; }).join('');
    $('#pfTbl').innerHTML='<table class="dense"><thead><tr><th>No</th><th>FT</th><th>Flow awal</th><th>Flow akhir</th><th>Qty flow</th><th>Groundtest</th><th>SS6</th><th>SAP</th><th>Deviasi vs SS6</th><th>Deviasi vs SAP</th></tr></thead><tbody>'+
      (h||'<tr><td colspan="10" class="empty">Belum ada data</td></tr>')+'</tbody><tfoot><tr><td colspan="4">TOTAL</td><td class="r num">'+n0(T.q)+'</td><td class="r num">'+n0(T.g)+'</td><td class="r num">'+n0(T.s)+'</td><td class="r num">'+n0(T.a)+'</td><td class="r">'+dev(T.q-T.g-T.s)+'</td><td class="r">'+dev(T.q-T.g-T.a)+'</td></tr></tfoot></table>';
    tcOpt($('#pfTbl table'),[2,3]);
    var sd=function(v){ return v===''||v==null?'-':(v>0?'+':'')+n0(Math.round(v)); }, nred=0;
    st.T={mode:'TABLE',cols:[{h:'No',a:'c'},{h:'FT',a:'c'},{h:'Flow awal',a:'r'},{h:'Flow akhir',a:'r'},{h:'Qty flow',a:'r'},{h:'Groundtest',a:'r'},{h:'SS6',a:'r'},{h:'SAP',a:'r'},{h:'Dev. SS6',a:'r'},{h:'Dev. SAP',a:'r'}],
      rows:R.rows.filter(function(r){ return r.qtyFlow!==''||r.ss6||r.sap; }).map(function(r,i){ var net=r.qtyFlow===''?'':r.qtyFlow-r.ground, ds=net===''?'':net-r.ss6, red=ds!==''&&r.ss6&&Math.abs(ds/r.ss6)>DEV_LIM; if(red) nred++;
        return {red:red,c:[String(i+1),r.ft,fs10Row(r)||r.flowAwal===''?'-':n0(r.flowAwal),fs10Row(r)||r.flowAkhir===''?'-':n0(r.flowAkhir),r.qtyFlow===''?'-':n0(r.qtyFlow),r.ground?n0(r.ground):'-',n0(r.ss6),n0(r.sap),sd(ds),sd(net===''?'':net-r.sap)]}; }),
      foot:['','TOTAL','','',n0(T.q),n0(T.g),n0(T.s),n0(T.a),sd(T.q-T.g-T.s),sd(T.q-T.g-T.a)]};
    st.T.nred=nred;
  }).catch(fail);
}

/* ================== DASHBOARD ================== */
function setModule(m){ goPage(m==='presisi'?'bulanan':'fu-recv'); }

/* Cuaca BMKG Mangkalapi: strip kecil di ujung kanan kotak tanggal Dashboard.
   Teks tampil sedikit saja; rincian lokasi/kondisi ada di tooltip. BMKG gagal
   = strip sembunyi, Dashboard tetap jalan. Refresh 10 menit. */
function dsCuacaIkon(kondisi){
  var k=String(kondisi||'').toLowerCase(), awan='<path d="M7 15a4 4 0 1 1 .6-7.96A5.5 5.5 0 0 1 18.3 9 3.5 3.5 0 0 1 17.5 15H7z"/>';
  var isi=awan;
  if(k.indexOf('petir')>=0) isi=awan+'<path d="M12 15l-2 4h3l-2 3"/>';
  else if(k.indexOf('hujan')>=0) isi=awan+'<path d="M8 18l-1 2M12 18l-1 2M16 18l-1 2"/>';
  else if(k.indexOf('kabut')>=0||k.indexOf('asap')>=0||k.indexOf('kabur')>=0) isi='<path d="M4 10h13M6 14h14M4 18h11"/>';
  else if(k.indexOf('cerah berawan')>=0) isi='<circle cx="8" cy="8" r="3"/><path d="M8 2v1.5M2 8h1.5M4 4l1 1M12 4l-1 1"/><path d="M10 20a3.5 3.5 0 1 1 .5-6.96A4.5 4.5 0 0 1 19.2 15 3 3 0 0 1 18.5 20H10z"/>';
  else if(k.indexOf('cerah')>=0) isi='<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.5 4.5l1.5 1.5M18 18l1.5 1.5M19.5 4.5L18 6M6 18l-1.5 1.5"/>';
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+isi+'</svg>';
}
function dsCuacaTampil(R){
  var el=document.getElementById('dsCuaca'); if(!el) return;
  var c=R&&R.cuaca, sk=c&&c.sekarang;
  if(!c||!sk||sk.suhu==null){ el.hidden=true; el.innerHTML=''; return; }
  var slot=function(x){ return x&&x.suhu!=null?'<span>'+esc(x.jam)+' · '+Math.round(x.suhu)+'°</span>':''; };
  var lok=c.lokasi||{};
  el.title=[lok.desa,lok.kecamatan].filter(Boolean).join(', ')+' · '+sk.kondisi+' '+sk.jam+' WITA · BMKG';
  el.innerHTML=dsCuacaIkon(sk.kondisi)+'<b>'+Math.round(sk.suhu)+'°</b>'+slot(c.siang)+slot(c.malam)+'<span class="ds-cuaca-src">BMKG</span>';
  el.hidden=false;
}
function dsCuacaMuat(){
  if(S.page!=='dash'||S.mode!=='GENERAL'||!document.getElementById('dsCuaca')) return;
  run('apiCuaca',S.token).then(dsCuacaTampil).catch(function(){ dsCuacaTampil(null); });
}
function dsCuacaStart(){
  if(F.dsCuacaTimer) clearInterval(F.dsCuacaTimer);
  dsCuacaMuat();
  F.dsCuacaTimer=setInterval(dsCuacaMuat,10*60*1000);
}

/* Discrepancy di paling atas Dashboard: ringkasan dari endpoint/menu Discrepancy Fuel,
   mengikuti periode Dashboard. Closing belum masuk (mis. awal bulan) memakai bulan
   sebelumnya dan diberi label tanggal closing terakhir. Klik membuka menu Discrepancy. */
function dsDiscBulan(b){
  return fetch('/api/reports/discrepancy?month='+b,{headers:{Authorization:'Bearer '+S.token}})
    .then(function(r){ return r.json().catch(function(){return {};}).then(function(j){ if(!r.ok) throw new Error(j.error||('HTTP '+r.status)); return j.rows||[]; }); });
}
function dsDiscPrev(b){ var d=new Date(Date.UTC(Number(b.slice(0,4)),Number(b.slice(5,7))-2,1)); return d.toISOString().slice(0,7); }
function dashDisc(rg,segar){
  var el=document.getElementById('dsDisc'); if(!el||S.page!=='dash'||S.mode!=='GENERAL'||typeof diHitung!=='function') return;
  var key=rg[0]+'|'+rg[1];
  if(segar&&F.dsDiscKey===key&&F.dsDiscAt&&Date.now()-F.dsDiscAt<60000&&el.innerHTML) return;
  var my=F.dsDiscSeq=(F.dsDiscSeq||0)+1;
  if(F.dsDiscKey!==key||!el.innerHTML) el.innerHTML='<div class="card"><h3><span>Discrepancy Fuel</span><small class="mu">Memuat…</small></h3></div>';
  var dari=rg[0], sampai=rg[1];
  var batas=new Date(Date.UTC(Number(sampai.slice(0,4)),Number(sampai.slice(5,7))-3,1)).toISOString().slice(0,10);
  if(dari<batas) dari=batas;
  var ambil=function(a,b){ return Promise.all(diDaftar(a,b).map(dsDiscBulan)).then(function(all){
    return all.reduce(function(x,y){return x.concat(y);},[]).sort(function(x,y){return x.d<y.d?-1:x.d>y.d?1:x.s-y.s;}); }); };
  ambil(dari,sampai).then(function(rows){
    var X=rows.length?diHitung(rows,dari,sampai,0):null;
    if(X&&X.sampai>=dari) return X;
    var pb=dsDiscPrev(sampai.slice(0,7)), pd=pb+'-01', ps=pb+'-'+String(daysIn(pb)).padStart(2,'0');
    if(ps<dari) return X;
    return ambil(pd,ps).then(function(r2){ return r2.length?diHitung(r2,pd,ps,0):X; });
  }).then(function(X){
    if(my!==F.dsDiscSeq||S.page!=='dash') return;
    var box=document.getElementById('dsDisc'); if(!box) return;
    F.dsDiscKey=key; F.dsDiscAt=Date.now();
    if(!X){ box.innerHTML='<div class="card"><h3><span>Discrepancy Fuel</span><small class="mu">Belum ada closing lengkap</small></h3></div>'; return; }
    var kartu=function(lab,b,sub){ return kpiU(lab,diP(b.p),'',sub+' · selisih '+diN(b.q)+' L · target ±'+diP(b.t,b.t<0.001?4:2),b.ok?'ok':'bad'); };
    box.innerHTML='<div class="sec-l">Discrepancy Fuel<small>closing terakhir '+diTgl(X.sampai)+' · shift '+diLblS(X.s)+' · klik untuk detail</small></div>'+
      '<div class="kpis k4 k5 ds-disc" role="button" tabindex="0" title="Buka Discrepancy Fuel" aria-label="Buka Discrepancy Fuel">'+
      kartu('Daily discrepancy',X.daily,X.lblDaily)+kartu('Weekly discrepancy',X.weekly,X.lblWeekly)+kartu(X.jdlTotal,X.total,X.lblTotal)+
      kpiU('Gain / loss',diN(X.gain),'L','aktual '+diN(X.aktual)+' L · ADM '+diN(X.adm)+' L',X.gain<0?'bad':'ok')+
      kpiU('ITO',diN(X.ito,2),'hari','target di atas '+diN(DI_T.ito,1)+' hari · pakai '+diN(X.pakai)+' L/hari',X.ito>DI_T.ito?'ok':'bad')+'</div>';
    var go=function(){ if(modeOk('fu-discrepancy')) goPage('fu-discrepancy'); };
    var strip=box.querySelector('.ds-disc'); if(strip){ strip.onclick=go; strip.onkeydown=function(e){ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); go(); } }; }
  }).catch(function(e){
    if(my!==F.dsDiscSeq||S.page!=='dash') return;
    var box=document.getElementById('dsDisc'); if(box) box.innerHTML='<div class="card"><h3><span>Discrepancy Fuel</span><small class="mu">Gagal dimuat: '+esc(e.message||e)+'</small></h3></div>';
  });
}
function pgDash(){
  var el=$('#page'); el.onclick=null; el.innerHTML='<div class="empty">Memuat…</div>';
  fuInit().then(function(){ if(S.page!=='dash') return; dashRender(); }).catch(fail);
}
function dashRender(){
  var el=$('#page'), t=fuToday(), adm=S.user.role==='ADMIN'&&S.mode==='GENERAL';
  if(!F.dsRng){ F.dsPre='m'; F.dsRng=[t.slice(0,8)+'01',t]; }   // phase 3: opens on "Bulan ini" (same API call, other dates)
  var rg=F.dsRng;
  var pre=function(id,lab){ return '<button type="button" data-r="'+id+'"'+(F.dsPre===id?' class="on"':'')+' aria-pressed="'+(F.dsPre===id)+'">'+lab+'</button>'; };
  el.innerHTML=pageH('Dashboard','<span id="dsLead">Memuat posisi stock…</span>',
       '<span class="chip ok" id="dsLive" title="Auto-refresh 15 detik">Live · 15 dtk</span>'+
      (lapBolehGeneral()?'<button type="button" class="btn acc sm" id="dsLapRcv">Laporan</button>':'')+
      '<button type="button" class="btn sm" id="dsLap">Laporan Fuel</button>'+
      '<button type="button" class="btn ghost sm tv-btn" id="dsTv" title="Tampilkan di TV (layar penuh)"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg> Mode TV</button>'+
      (adm?'<button type="button" class="btn ghost sm" id="dsCfg" title="Pemakaian per hari & kapasitas maintank"><svg class="u-va2" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg> Setting</button>':''))+
    uiFilter({aria:'Periode dashboard',presets:'<div class="seg rd-presets ds-pre" id="dsPre" role="group" aria-label="Preset periode">'+pre('d','Hari ini')+pre('w','7 hari')+pre('m','Bulan ini')+'</div>',
      fields:[uiFld('Dari','<input type="date" id="dsA" value="'+rg[0]+'">'),uiFld('Sampai','<input type="date" id="dsB" value="'+rg[1]+'">')],
      tools:'<div id="dsCuaca" class="ds-cuaca" hidden></div>'}) +
    '<div id="dsDisc"></div>'+
    '<div id="dsKpi"></div>'+
    '<div id="dsHead">'+uiEmpty('Memuat posisi stock…','')+'</div>'+
    '<div id="dsBody"></div>';
  el.querySelectorAll('[data-go]').forEach(function(b){ b.onclick=function(){goPage(b.dataset.go);}; }); if(adm&&window.FCdashAdmin) FCdashAdmin();
  $('#dsPre').onclick=function(e){ var b=e.target.closest('button'); if(!b) return; var k=b.dataset.r, a=t;
    if(k==='w') a=fuKeyAddC(t,-6); if(k==='m') a=t.slice(0,8)+'01'; F.dsPre=k; F.dsRng=[a,t]; dashRender(); };
  var ch=function(){ var a=$('#dsA').value,b=$('#dsB').value||a; if(!a) return; if(b<a) b=a; F.dsPre=''; F.dsRng=[a,b]; dashRender(); };
  $('#dsA').onchange=ch; $('#dsB').onchange=ch;
  dsCuacaStart(); dashDisc(rg);
  if($('#dsCfg')) $('#dsCfg').onclick=function(){ if(F.dsR) dashCfg(F.dsR.cfg); };
  $('#dsTv').onclick=tvOpen;
  $('#dsLap').onclick=lapFuel;
  if($('#dsLapRcv')) $('#dsLapRcv').onclick=lapRcvOpen;
  runC('apiDashboard',S.token,rg[0],rg[1]).then(function(R){ if(S.page!=='dash') return; F.dsR=R; dashHead(R); dashBody(R); liveStamp('dsLive'); })
    .catch(function(e){ var x=$('#dsHead'); if(x) x.innerHTML=uiEmpty('Dashboard belum bisa dimuat',esc(e&&e.message||e)); $('#dsBody').innerHTML=''; var l=$('#dsLead'); if(l) l.textContent=''; });
}
function fuKeyAddC(k,n){ var d=new Date(k+'T00:00:00Z'); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10); }
function rib(v){ return Math.round((Number(v)||0)/1000)*1000; }   // bulatkan ke ribuan liter terdekat (≥500 naik)
function bfSndCtx(c){ if(!c||!c.sounding) return ''; var x=c.sounding; if(!x.count) return 'belum ada sounding';
  var f=function(k){ var a=String(k||'').split('|'); return a[0]?fdate(a[0])+' shift '+a[1]:'-'; };
  return 'sounding '+x.count+'/'+x.total+' storage · terakhir '+f(x.latest)+(x.oldest&&x.oldest!==x.latest?' · tertua '+f(x.oldest):'')+(x.carried?' · sebagian dari shift/tanggal sebelumnya':''); }
function bfQtyLabel(q,date,shift,carried){ return fn0(q)+(carried&&date?'<br><small class="mu">snd '+fdate(date)+' shift '+shift+'</small>':''); }
/* Tanggal tutup data: shift terakhir yang sounding maintank-nya dan upload SS6-nya sudah masuk.
   Penerimaan & transfer diinput langsung (real-time), jadi tidak membatasi. SAP tidak ikut syarat:
   tanggalnya ditampilkan terpisah dan dipakai untuk presisi SS6 vs SAP saja. Hanya tampilan. */
function dashCut(R){ var c=R.context||{}, p=R.pos||{}, k=function(d,s){ return d?d+'|'+s:''; };
  var sk=k(p.d,p.s), s6=c.ss6Max?k(c.ss6Max.d,c.ss6Max.s):'', cut=sk&&s6?(s6<sk?s6:sk):sk, a=cut.split('|');
  var C={d:a[0]||'', s:Number(a[1])||0, snd:p, ss6:c.ss6Max||null, sap:c.sapMax||'', pen:c.penMax||'', trf:c.trfMax||''};
  C.tmp=!!C.d&&(R.to>C.d||(R.to===C.d&&C.s<2)); return C; }
function dashCutAfter(C,d,sh){ return !!C&&!!C.d&&(d>C.d||(d===C.d&&Number(sh)>C.s)); }
function dashCutH(C){ if(!C||!C.d) return '';
  var f=function(d){ return d?sdate(d):'belum ada'; };
  return '<div class="ds-cut"><span class="chip ds-cut-ok">Data lengkap s/d '+fdate(C.d)+' · shift '+C.s+'</span>'+
    (C.tmp?'<span class="chip warn">Sementara — data belum lengkap</span>':'')+dashSapChip(C)+
    '<span class="ds-cut-s">Sounding '+(C.snd&&C.snd.d?f(C.snd.d)+' shift '+C.snd.s:'belum ada')+' · SS6 '+(C.ss6?f(C.ss6.d)+' shift '+C.ss6.s:'belum ada')+
    ' · penerimaan & transfer real-time (s/d '+f(C.pen>C.trf?C.pen:C.trf)+')</span></div>'; }
/* SAP tampil terpisah dan tidak jadi syarat tutup data. Data SAP hanya punya tanggal (tanpa shift):
   lebih lama dari tanggal tutup data = belum lengkap (kuning), sama atau lebih baru = lengkap. */
function dashSapChip(C){ if(!C) return '';
  if(!C.sap) return '<span class="chip warn">SAP belum ada</span>';
  var ok=!!C.d&&C.sap>=C.d; return '<span class="chip '+(ok?'ok':'warn')+'">SAP s/d '+sdate(C.sap)+' · '+(ok?'lengkap':'belum lengkap')+'</span>'; }
/* sensor tangki InTank (o.sensor dari server): pembanding saja, stok tetap dari administrasi/sounding */
function snJam(s){ var h=String(s.jam||''); return (h.slice(0,10)===fuToday()?'':sdate(h.slice(0,10))+' ')+h.slice(11).replace(':','.'); }
function snChips(s){ return !s?'':s.offline?chip('Sensor offline','bad'):s.beda?chip('Sensor beda jauh','warn'):''; }
function snRows(s){ return !s?[]:[[(s.offline?'Sensor terakhir ':'Sensor live ')+'<small class="mu">'+esc(snJam(s))+'</small>',n0(Math.round(s.volume))+' L']].concat(
  s.selisihAdm==null?[]:[['Sensor − administrasi saat ini',dev(s.selisihAdm)+' L']]); }
function snMore(s){ return !s?'':(s.selisihAcuan==null?'':'<div><span>Sensor − stok acuan (administrasi + selisih sounding)</span><b>'+dev(s.selisihAcuan)+' L</b></div>')+
  (s.administrasi==null?'':'<div><span>Stok administrasi saat ini</span><b>'+n0(Math.round(s.administrasi))+' L</b></div>')+
  '<div><span>Level · suhu sensor</span><b>'+(s.levelCm==null?'-':s.levelCm.toFixed(1).replace('.',',')+' cm')+' · '+(s.suhu==null?'-':s.suhu.toFixed(1).replace('.',',')+' °C')+'</b></div>'; }
function dashHead(R){
  var S0=R.snap, cfg=R.cfg, tot={a:0,s:0,aS:0,sv:0,ns:0,n:0,mt:0,ft:0,fs10:0};
  S0.forEach(function(o){ tot.a+=o.admin; tot.n++; var hs=o.snd!==''&&o.snd!=null; if(hs){ tot.s+=Number(o.snd); tot.aS+=o.admin; tot.ns++; } tot.sv+=hs?Number(o.snd):o.admin; if(o.jenis==='MAINTANK') tot.mt+=o.admin; else if(o.jenis==='FS10') tot.fs10+=o.admin; else tot.ft+=o.admin; });
  /* satu sumber: coverage dari server (R.utama) — stok administrasi semua storage / pemakaian resmi; batas Aman >=5, Waspada >=3, Kritis <3 hari */
  var U=R.utama||null, cov=U&&U.coverage&&U.coverage.hari!=null?U.coverage.hari:(cfg.pakai?tot.a/cfg.pakai:0), cc=cov>=5?'ok':cov>=3?'warn':'bad';
  var MT=S0.filter(function(o){return o.jenis==='MAINTANK';}).sort(function(a,b){return a.kode.localeCompare(b.kode);});
  var rk=0, rkS=0, cap=0; MT.forEach(function(o){ cap+=o.cap; rk+=Math.max(0,o.cap-o.admin); rkS+=Math.max(0,o.cap-(o.snd===''||o.snd==null?o.admin:Number(o.snd))); });
  var need=rk+R.out1, plan=rib(need);
  var V=R.validity||{valid:true,reasons:[]}, headValid=V.valid!==false;
  var invalidNote='tidak valid, stok & kapasitas belum resmi'+(V.reasons&&V.reasons.length?' ('+V.reasons.join('; ')+')':'');
  var tank=function(o){ var capOk=o.capValid&&o.admin>=0, snd=o.snd===''||o.snd==null?null:Number(o.snd), pRaw=capOk&&o.cap&&snd!=null?snd/o.cap:0, over=capOk&&o.cap&&snd!=null&&snd>o.cap, p=Math.max(0,Math.min(1,pRaw)), ps=capOk&&o.cap?Math.max(0,Math.min(1,o.admin/o.cap)):null, H=118, col=over?'ch-lbad':p>=.85?'ch-sok':p>=.4?'ch-s1':'ch-swarn';
    return '<div class="tk"><svg viewBox="0 0 70 136" class="tk-s"><rect x="6" y="6" width="58" height="'+(H+6)+'" rx="10" class="tk-bg"/>'+
      '<rect x="9" y="'+(9+H*(1-p))+'" width="52" height="'+(H*p)+'" rx="7" class="'+col+'" opacity=".9"/>'+(ps!=null?'<line x1="4" x2="66" y1="'+(9+H*(1-ps))+'" y2="'+(9+H*(1-ps))+'" class="ch-lbad" stroke-width="2" stroke-dasharray="4 3"/>':'')+
      '<text x="35" y="'+Math.min(126,Math.max(24,9+H*(1-p)+16))+'" text-anchor="middle" font-size="13" font-weight="700" class="'+(p>0.15?'tk-on':'ch-lbl')+'">'+(capOk&&snd!=null?Math.round(pRaw*100)+'%':'—')+'</text></svg>'+
      '<div class="tk-i"><b>'+esc(o.kode)+'</b><div><small>Stok administrasi</small><b class="g-admin">'+n0(o.admin)+'</b></div><div><small>Actual Stock</small>'+(snd==null?'<span class="mu">-</span>':n0(snd)+(o.sndD?'<br><small class="mu">snd '+fdate(o.sndD)+' shift '+o.sndS+'</small>':''))+'</div><div><small>Deviasi</small>'+(snd==null?'<span class="mu">-</span>':(snd-o.admin>0?'+':'')+n0(Math.round(snd-o.admin)))+'</div>'+
      '<div><small>'+(over?'Melebihi kapasitas':'Ruang kosong')+'</small><span class="rk">'+(!capOk?'tidak valid':snd==null?'-':n0(o.cap-snd))+'</span></div><div class="mu u-fs11">'+(o.capValid?'kapasitas '+n0(o.cap):'kapasitas belum resmi (default '+n0(o.cap)+')')+'</div></div></div>'; };
  var FTs=S0.filter(function(o){return o.jenis!=='MAINTANK';}).sort(function(a,b){return a.kode.localeCompare(b.kode,undefined,{numeric:true});});
  var hH='<div class="dhl"><div class="hl-pos"><span class="dot"></span>POSISI STOCK · '+fdate(R.pos.d).toUpperCase()+' · SHIFT '+R.pos.s+'</div>'+
    (headValid?'':'<div class="note"><b>Coverage, ruang kosong, persen kapasitas, dan plan order '+esc(invalidNote)+'.</b></div>')+
    '<div class="hl-g">'+
      '<div class="hl-c"><small>TOTAL STOK ADMINISTRASI</small><b>'+n0(tot.a)+' <i>L</i></b><div class="hl-s">Stok aktual sounding <b>'+(tot.ns?n0(tot.sv)+' L':'-')+'</b>'+(tot.ns?' · selisih (aktual − administrasi) <b>'+(tot.s-tot.aS>0?'+':'')+n0(Math.round(tot.s-tot.aS))+'</b>':'')+'</div>'+
        '<div class="hl-sp"><span>Maintank <b>'+n0(tot.mt)+'</b></span><span>FS10 <b>'+n0(tot.fs10)+'</b></span><span>FT <b>'+n0(tot.ft)+'</b></span></div></div>'+
      '<div class="hl-c"><small>COVERAGE STOCK</small>'+(headValid?'<b class="cv-'+cc+'">'+cov.toFixed(1).replace('.',',')+' <i>hari</i></b><div class="cv-bar"><i class="cv-'+cc+'" style="width:'+Math.min(100,cov/10*100).toFixed(1)+'%"></i></div>':'<b class="cv-bad">Tidak valid</b><div class="cv-bar"><i class="cv-bad" style="width:0%"></i></div>')+
        '<div class="hl-s">Rata-rata Refueling shift 1 <b>'+(R.avg1n?n0(Math.round(R.avg1))+' L':'-')+'</b></div></div>'+
      '<div class="hl-c po"><small>ESTIMASI PLAN ORDER</small><b>'+(headValid?n0(plan)+' <i>L</i>':'Tidak valid')+'</b>'+
        '<div class="po-r"><span>Ruang kosong maintank</span><b>'+(headValid?n0(rk):'tidak valid')+'</b></div><div class="po-r"><span>Pengeluaran FT shift 1 · '+fdate(R.yest)+'</span><b>+ '+n0(R.out1)+'</b></div><div class="po-r t"><span>Total kebutuhan</span><b>'+(headValid?n0(need):'tidak valid')+'</b></div>'+
        '<div class="hl-s">'+(V.kapasitasResmi?'Kapasitas maintank '+n0(cap)+' L':'Kapasitas maintank belum resmi (default total '+n0(cap)+' L)')+'</div></div>'+
    '</div>'+
    '<div class="tk-g">'+MT.map(tank).join('')+'</div>'+
    (FTs.length?'<div class="ft-st">'+FTs.map(function(o){ var dv=o.snd===''||o.snd==null?null:Number(o.snd)-o.admin;
      return '<div class="fc"><b>'+esc(o.kode)+'</b><span>'+n0(o.admin)+'</span><small>'+(dv==null?'belum sounding':'snd '+n0(o.snd)+' · '+(dv>0?'+':'')+n0(Math.round(dv)))+'</small></div>'; }).join('')+'</div>':'')+
  '</div>';
  F.dsHeadH=hH; F.dsSum={a:tot.a,sv:tot.ns?tot.sv:null,cov:cov,cc:cc,plan:plan,pos:R.pos,mt:tot.mt,ft:tot.ft,valid:headValid,invalidNote:invalidNote,
    sd:tot.ns?tot.s-tot.aS:null,fs10:tot.fs10};
  F.dsFt=FTs;
  var hx=$('#dsHead'); if(!hx||S.tv) return;
  /* phase 3 screen: one gauge per maintank + coverage / plan order card (TV keeps hH above) */
  var low=null;
  var gs=MT.map(function(o){ var capOk=o.capValid&&o.admin>=0&&o.cap>0, snd=o.snd===''||o.snd==null?null:Number(o.snd), p=capOk&&snd!=null?snd/o.cap*100:null, over=p!=null&&snd>o.cap, dv=snd==null?null:snd-o.admin;
    var sndLbl=snd!=null&&o.sndD?'<br><small class="mu">snd '+fdate(o.sndD)+' shift '+o.sndS+'</small>':'';
    if(p!=null&&(!low||p<low.p)) low={k:o.kode,p:p};
    return uiGauge({name:o.kode,p:p==null?null:Math.min(100,p),label:p==null?'—':Math.round(p)+'%',tone:over?'bad':p!=null&&p<40?'warn':'',
      chips:(p==null?chip(snd==null?'Belum sounding':'kapasitas belum resmi','mute'):over?chip('Melebihi kapasitas','bad'):p<40?chip('Rendah','warn'):chip('Aman','ok')),
      rows:[['Stok administrasi','<b class="g-admin">'+n0(o.admin)+' L</b>'],['Actual Stock',snd==null?'-':n0(snd)+' L'+sndLbl],['Deviasi',dv==null?'-':(dv>0?'+':'')+n0(Math.round(dv))+' L'],[over?'Melebihi kapasitas':'Ruang kosong',!capOk?'tidak valid':snd==null?'-':n0(o.cap-snd)+' L']],
      more:'<details data-keep="dsG-'+esc(o.kode)+'"'+keepOpen('dsG-'+o.kode)+'><summary>Rincian</summary><div class="g-rows">'+
        '<div><span>Kapasitas</span><b>'+n0(o.cap)+' L'+(o.capValid?'':' (default)')+'</b></div></div></details>'}); }).join('');
  var covTxt=cov.toFixed(1).replace('.',',');
  var covH='<div class="card cov" style="align-self:start;height:fit-content"><div><small>Coverage stock</small>'+(headValid?'<b class="big '+cc+'">'+covTxt+'<i>hari</i></b>':'<b class="big bad">Tidak valid</b>')+
      '<small>Rata-rata Refueling shift 1 '+(R.avg1n?'<b>'+n0(Math.round(R.avg1))+' L</b>':'-')+'</small></div>'+
    '<div><small>Estimasi plan order</small><b class="big">'+(headValid?n0(plan)+'<i>L</i>':'Tidak valid')+'</b></div>'+
    '<details data-keep="dsPo"'+keepOpen('dsPo')+'><summary>Rincian plan order</summary>'+
      '<div class="po-r"><span>Ruang kosong maintank</span><b>'+(headValid?n0(rk):'tidak valid')+'</b></div><div class="po-r"><span>Pengeluaran FT shift 1 · '+fdate(R.yest)+'</span><b>+ '+n0(R.out1)+'</b></div>'+
      '<div class="po-r t"><span>Total kebutuhan</span><b>'+(headValid?n0(need):'tidak valid')+'</b></div>'+
      '<small>'+(V.kapasitasResmi?'Kapasitas maintank '+n0(cap)+' L':'Kapasitas maintank belum resmi (default total '+n0(cap)+' L)')+'</small></details></div>';
  hx.innerHTML=(headValid&&cov<3?'<div class="note" style="background:#fef2f2;border:1px solid #fecaca;color:#991b1b;border-radius:10px;padding:12px 14px;margin-bottom:12px"><b>STOK KRITIS</b> · coverage '+covTxt+' hari · total stock '+n0(tot.a)+' L</div>':'')+'<div class="sec-l">Posisi stock<small>bar Actual Stock · angka sorot administrasi · '+fdate(R.pos.d)+' · shift '+R.pos.s+'</small></div>'+
    (headValid?'':'<div class="note"><b>Coverage, ruang kosong, persen kapasitas, dan plan order '+esc(invalidNote)+'.</b></div>')+
    '<div class="gauges g-cov" style="align-items:start;--gn:'+Math.max(1,MT.length)+'">'+gs+covH+'</div>'+
    (typeof FCintankHTML==='function'?FCintankHTML(MT,R):'');
  var ld=$('#dsLead'); if(ld) ld.innerHTML='Stock akhir <b class="num">'+n0(tot.a)+' L</b>'+(headValid?' · coverage <b class="num">'+covTxt+' hari</b>':'')+(low?' · tangki terendah <b>'+esc(low.k)+'</b> ('+Math.round(low.p)+'%)':'');
}
function svgComboOutDev(days,u){
  var n=days.length, step=Math.max(20,Math.min(44,640/Math.max(n,1))), W=56+n*step, H=190, top=14;
  var mxO=1,mxD=1; u.out.forEach(function(v){ if(v>mxO) mxO=v; }); u.dev.forEach(function(v){ if(v!=null&&Math.abs(v)>mxD) mxD=Math.abs(v); });
  var yO=function(v){ return top+H-(v/mxO)*H; }, yD=function(v){ return top+H/2-(v/mxD)*(H/2-6); }, x=function(i){ return 50+i*step+step/2; }, o='';
  [0,0.5,1].forEach(function(f){ var gv=mxO*f, gy=yO(gv); o+='<line class="ch-grid" x1="46" x2="'+W+'" y1="'+gy+'" y2="'+gy+'"/><text class="ch-ax" x="42" y="'+(gy+3)+'" text-anchor="end" font-size="9">'+n0(gv)+'</text>'; });
  days.forEach(function(d,i){ var v=u.out[i]||0, h=(v/mxO)*H, bw=Math.min(22,step-6);
    o+='<rect class="ch-sout" x="'+(x(i)-bw/2)+'" y="'+(top+H-h)+'" width="'+bw+'" height="'+h+'" rx="2"><title>'+esc(u.kode)+' '+fdate(d)+' pengeluaran: '+n0(v)+' L</title></rect>';
    o+='<text class="ch-ax" x="'+x(i)+'" y="'+(top+H+14)+'" text-anchor="middle" font-size="9">'+(+d.slice(8,10))+'</text>'; });
  o+='<line class="ch-l3" x1="46" x2="'+W+'" y1="'+yD(0)+'" y2="'+yD(0)+'" stroke-dasharray="4 3" stroke-width="1"/>';
  var seg=[], flush=function(){ if(seg.length>1) o+='<polyline class="ch-l3" points="'+seg.join(' ')+'" fill="none" stroke-width="2.5" stroke-linejoin="round"/>'; seg=[]; };
  u.dev.forEach(function(v,i){ if(v==null||!isFinite(v)){ flush(); return; } seg.push(x(i).toFixed(1)+','+yD(v).toFixed(1)); }); flush();
  u.dev.forEach(function(v,i){ if(v==null||!isFinite(v)) return;
    o+='<circle class="ch-dot ch-l3" cx="'+x(i).toFixed(1)+'" cy="'+yD(v).toFixed(1)+'" r="3" stroke-width="2"><title>'+esc(u.kode)+' '+fdate(days[i])+' deviasi: '+dev(Math.round(v))+' L</title></circle>'; });
  return '<div class="lg"><span><i class="ch-sout"></i>Total pengeluaran</span><span><i class="ch-s3"></i>Deviasi '+esc(u.kode)+'</span></div>'+
    '<svg viewBox="0 0 '+W+' '+(H+top+22)+'" class="bars" preserveAspectRatio="xMinYMin meet">'+o+'</svg>'; }

/* Pengeluaran dan deviasi satu unit: dua grafik bertumpuk dengan skala sendiri (tidak ada dua sumbu Y).
   Deviasi: merah = minus, abu = plus. Hari setelah tanggal tutup data ditandai sementara. */
function svgOutDevSplit(days,u,C){
  var n=days.length, step=Math.max(16,Math.min(40,640/Math.max(n,1))), W=60+n*step, x=function(i){ return 56+i*step+step/2; }, bw=Math.max(6,Math.min(20,step-6));
  var mxO=1, mxD=1; u.out.forEach(function(v){ if(v>mxO) mxO=v; }); u.dev.forEach(function(v){ if(v!=null&&isFinite(v)&&Math.abs(v)>mxD) mxD=Math.abs(v); });
  var nice=function(m){ var p=Math.pow(10,Math.floor(Math.log10(m))); return Math.ceil(m/p)*p; }; mxO=nice(mxO); mxD=nice(mxD);
  var tmpX=null; if(C&&C.d){ for(var i=0;i<n;i++){ if(days[i]>C.d){ tmpX=x(i)-step/2; break; } } }
  var shade=function(h){ return tmpX==null?'':'<rect x="'+tmpX.toFixed(1)+'" y="0" width="'+(W-tmpX).toFixed(1)+'" height="'+h+'" class="ch-tmp"><title>Sementara — data belum lengkap</title></rect>'; };
  var H1=130, o1=shade(H1+8), H2=120, mid=8+H2/2, o2=shade(H2+16);
  [0,0.5,1].forEach(function(f){ var gv=mxO*f, gy=8+H1-(gv/mxO)*H1; o1+='<line class="ch-grid" x1="52" x2="'+W+'" y1="'+gy+'" y2="'+gy+'"/><text class="ch-ax" x="48" y="'+(gy+3)+'" text-anchor="end" font-size="9">'+n0(gv)+'</text>'; });
  days.forEach(function(d,i){ var v=u.out[i]||0, h=(v/mxO)*H1;
    o1+='<rect class="ch-sout" x="'+(x(i)-bw/2)+'" y="'+(8+H1-h)+'" width="'+bw+'" height="'+h+'" rx="2"><title>'+esc(u.kode)+' '+fdate(d)+' pengeluaran: '+n0(v)+' L</title></rect>'; });
  [-1,0,1].forEach(function(f){ var gv=mxD*f, gy=mid-(gv/mxD)*(H2/2); o2+='<line class="ch-grid" x1="52" x2="'+W+'" y1="'+gy+'" y2="'+gy+'"/><text class="ch-ax" x="48" y="'+(gy+3)+'" text-anchor="end" font-size="9">'+(gv>0?'+':'')+n0(gv)+'</text>'; });
  days.forEach(function(d,i){ var v=u.dev[i];
    if(v!=null&&isFinite(v)){ var h=Math.max(1,Math.abs(v)/mxD*(H2/2));
      o2+='<rect class="'+(v<0?'ch-sbad':'ch-smu')+'" x="'+(x(i)-bw/2)+'" y="'+(v<0?mid:mid-h)+'" width="'+bw+'" height="'+h+'" rx="2"><title>'+esc(u.kode)+' '+fdate(d)+' deviasi: '+dev(Math.round(v))+' L</title></rect>'; }
    o2+='<text class="ch-ax" x="'+x(i)+'" y="'+(8+H2+14)+'" text-anchor="middle" font-size="9">'+(+d.slice(8,10))+'</text>'; });
  return '<div class="lg"><span><i class="ch-sout"></i>Pengeluaran '+esc(u.kode)+' (L)</span>'+(tmpX!=null?'<span><i class="ch-tmp"></i>Sementara</span>':'')+'</div>'+
    '<svg viewBox="0 0 '+W+' '+(H1+12)+'" class="bars" preserveAspectRatio="xMinYMin meet">'+o1+'</svg>'+
    '<div class="lg"><span><i class="ch-sbad"></i>Deviasi minus</span><span><i class="ch-smu"></i>Deviasi plus</span></div>'+
    '<svg viewBox="0 0 '+W+' '+(H2+26)+'" class="bars" preserveAspectRatio="xMinYMin meet">'+o2+'</svg>'; }
/* "Perlu perhatian" dikelompokkan per jenis masalah dengan jumlahnya (catatan lengkap tetap bisa dibuka). */
var ATT_KIND={'pen-na':'Penerimaan deviasi di luar ±0,30% tanpa approval','trf-na':'Transfer deviasi di luar ±0,30% tanpa approval','jalur':'Loncat flow tanpa revisi',
  'low':'Maintank stok rendah (< 40%)','pen-ap':'Penerimaan deviasi, sudah approval','trf-ap':'Transfer deviasi, sudah approval',
  'snd-mt':'Maintank belum sounding','snd-ft':'FT belum sounding','kalib':'Kalibrasi DT expired','blend':'Blend di atas ambang','lain':'Lainnya'};
function uiAttGroups(items){
  var G={}, ord=[];
  items.forEach(function(a){ var k=a.k||'lain', g=G[k]; if(!g){ g=G[k]={n:0,t:a.t,go:a.go,r:a.r!=null?a.r:(a.t==='bad'?0:3)}; ord.push(k); }
    g.n++; if(a.t==='bad') g.t='bad'; var r=a.r!=null?a.r:(a.t==='bad'?0:3); if(r<g.r) g.r=r; });
  ord.sort(function(x,y){ return G[x].r-G[y].r||G[y].n-G[x].n; });
  if(!ord.length) return {n:0,h:uiEmpty('Tidak ada yang perlu perhatian','Tidak ada catatan pada periode ini.')};
  return {n:ord.length,h:'<ul class="att att-g">'+ord.map(function(k){ var g=G[k], go=g.go&&modeOk(g.go)?'<button type="button" class="att-go" data-att-go="'+g.go+'">Buka ›</button>':'<span class="go"></span>';
    return '<li class="'+(g.t==='bad'?'bad':'warn')+'"><i class="dot"></i><span class="d num">'+n0(g.n)+'</span><span class="ut">'+esc(ATT_KIND[k]||k)+'</span>'+go+'</li>'; }).join('')+'</ul>'}; }

/* Report Pengeluaran FT: per FT dua bar berdampingan, Pengisian Awal Shift dan Tengah Hari */
function dashFtChart(){
  var box=$('#dsFtChart'); if(!box) return;
  var d=F.dsFtD||fuToday(), sh=Number(F.dsFtS||1);
  var tt=$('#dsFtTitle'); if(tt) tt.textContent='REPORT PENGELUARAN FT SHIFT '+sh;
  box.innerHTML='<div class="empty">Memuat…</div>';
  runC('apiFuelList',S.token,'TRANSFER',d,d).then(function(rows){
    if(S.page!=='dash'||!$('#dsFtChart')) return;
    var codes=(F.dsFt||[]).map(function(o){return o.kode;}), by={};
    codes.forEach(function(c){ by[c]={a:0,t:0}; });
    (rows||[]).forEach(function(r){
      if(Number(r.SHIFT)!==sh) return;
      var ke=String(r.KE||'').trim(); if(!ke||/^FS1[1-5]$/.test(ke)) return;
      if(!by[ke]){ by[ke]={a:0,t:0}; codes.push(ke); }
      var q=Math.max(0,trfQty(r)||0);
      if(Number(r.PENGISIAN)===2) by[ke].t+=q; else by[ke].a+=q;
    });
    codes.sort(function(a,b){return a.localeCompare(b,undefined,{numeric:true});});
    var mx=1, totA=0, totT=0;
    codes.forEach(function(c){ mx=Math.max(mx,by[c].a,by[c].t); totA+=by[c].a; totT+=by[c].t; });
    var nice=Math.pow(10,Math.floor(Math.log10(mx))); mx=Math.ceil(mx/nice)*nice;
    var H=240, top=26, gw=64, bw=20, W=58+codes.length*gw, o='';
    var y=function(v){ return top+H-(v/mx)*H; };
    for(var g=0;g<=4;g++){ var gv=mx*g/4, gy=y(gv);
      o+='<line class="ch-grid" x1="52" x2="'+(W-8)+'" y1="'+gy+'" y2="'+gy+'"/><text class="ch-ax" x="46" y="'+(gy+3)+'" text-anchor="end" font-size="10">'+n0(gv)+'</text>'; }
    codes.forEach(function(c,i){
      var x0=58+i*gw+10, v=by[c];
      [[v.a,'ftch-a','Pengisian Awal Shift'],[v.t,'ftch-t','Pengisian Tengah Hari']].forEach(function(b,bi){
        var h=(b[0]/mx)*H, x=x0+bi*(bw+3);
        o+='<rect class="'+b[1]+'" x="'+x+'" y="'+(top+H-h)+'" width="'+bw+'" height="'+h+'" rx="4"><title>'+esc(c)+' · '+b[2]+': '+n0(b[0])+' L</title></rect>';
        if(b[0]>0) o+='<text class="ftch-v" x="'+(x+bw/2)+'" y="'+(top+H-h-5)+'" text-anchor="middle">'+n0(b[0])+'</text>';
      });
      o+='<text class="ftch-c" x="'+(x0+bw+1)+'" y="'+(top+H+16)+'" text-anchor="middle">'+esc(c)+'</text>';
    });
    var sub=$('#dsFtSub'); if(sub) sub.textContent=fdate(d)+' · Awal Shift '+n0(totA)+' L · Tengah Hari '+n0(totT)+' L';
    box.innerHTML='<div class="ftch-scroll"><svg viewBox="0 0 '+W+' '+(top+H+30)+'" class="ftch" style="min-width:'+W+'px" preserveAspectRatio="xMinYMin meet">'+o+'</svg></div>';
  }).catch(function(e){ var b=$('#dsFtChart'); if(b) b.innerHTML=uiEmpty('Chart belum bisa dimuat',esc(e&&e.message||e)); });
}
/* Grafik stok tangki FT: Closing (ADM akhir) vs Actual (sounding) per shift, bar berdampingan */
function dashFtStockChart(){
  var box=$('#dsStChart'); if(!box) return;
  var d=F.dsStD||fuToday(), sh=Number(F.dsStS||1);
  var tt=$('#dsStTitle'); if(tt) tt.textContent='STOK TANGKI FT SHIFT '+sh;
  box.innerHTML='<div class="empty">Memuat…</div>';
  runC('apiFuelClosing',S.token,d).then(function(R){
    if(S.page!=='dash'||!$('#dsStChart')) return;
    var shR=(R.shifts||[]).filter(function(x){return Number(x.shift)===sh;})[0]||{rows:[]};
    var rows=(shR.rows||[]).filter(function(x){return x.jenis==='FT';});
    var mx=1, totC=0, totA=0, nA=0;
    rows.forEach(function(x){ mx=Math.max(mx,Number(x.akhir)||0,x.qty===''||x.qty==null?0:Number(x.qty)); totC+=Number(x.akhir)||0; if(x.qty!==''&&x.qty!=null){ totA+=Number(x.qty); nA++; } });
    var nice=Math.pow(10,Math.floor(Math.log10(mx))); mx=Math.ceil(mx/nice)*nice;
    /* urut dari selisih terbesar (closing − actual); FT tanpa sounding di bawah */
    var sel=function(x){ return x.qty===''||x.qty==null?null:(Number(x.akhir)||0)-Number(x.qty); };
    rows.sort(function(a,b){ var sa=sel(a), sb=sel(b); if(sa==null&&sb==null) return String(a.kode).localeCompare(String(b.kode),undefined,{numeric:true}); if(sa==null) return 1; if(sb==null) return -1; return sb-sa; });
    var tmp=dashCutAfter(F.dsCut,d,sh), chipT=$('#dsStTmp'); if(chipT) chipT.style.display=tmp?'':'none';
    var o=rows.map(function(x){ var lab=/^FT/i.test(x.kode)?x.kode:'FT '+x.kode, c=Number(x.akhir)||0, a=x.qty===''||x.qty==null?null:Number(x.qty), sv=sel(x);
      var wc=Math.max(0,Math.min(100,c/mx*100)), wa=a==null?0:Math.max(0,Math.min(100,a/mx*100));
      return '<div class="fts-r" data-tip="'+esc(lab+' · closing '+n0(c)+' L · actual '+(a==null?'belum sounding':n0(a)+' L'))+'"><b>'+esc(lab)+'</b>'+
        '<span class="fts-t">'+(a==null?'':'<i class="fts-a" style="width:'+wa.toFixed(1)+'%"></i>')+'<i class="fts-c" style="left:'+wc.toFixed(1)+'%"></i></span>'+
        '<span class="fts-v num">'+(sv==null?'<span class="mu">belum sounding</span>':(sv>0?'+':'')+n0(Math.round(sv))+' L')+'</span></div>'; }).join('');
    var sub=$('#dsStSub'); if(sub) sub.textContent=fdate(d)+' shift '+sh;
    box.innerHTML=rows.length?'<div class="fts">'+o+'</div>':uiEmpty('Belum ada data FT','');
  }).catch(function(e){ var b=$('#dsStChart'); if(b) b.innerHTML=uiEmpty('Grafik belum bisa dimuat',esc(e&&e.message||e)); });
}

function dashBody(R){
  var lim=DEV_LIM, pen=R.pen, trf=R.trf;
  var P={q:0,n:pen.length,da:0,qa:0,dd:0,qd:0,red:0,rit:0,ritQ:0,apr:0,b60:0,sup:{},supDev:{},tdn:{}};
  pen.forEach(function(r){ var c=recvCalc(r), q=r.QTY_FLOW!==''&&r.QTY_FLOW!=null?Number(r.QTY_FLOW):(c.qty||0), da=r.DEV_ACT!==''&&r.DEV_ACT!=null?Number(r.DEV_ACT):c.devAct, dd=r.DEV_DO!==''&&r.DEV_DO!=null?Number(r.DEV_DO):c.devDo;
    P.q+=q; if(da!=null&&!isNaN(da)){ P.da+=da; P.qa+=q; } if(dd!=null&&!isNaN(dd)){ P.dd+=dd; P.qd+=q; }
    if((q&&da!=null&&Math.abs(da/q)>lim)||(q&&dd!=null&&Math.abs(dd/q)>lim)) P.red++;
    /* kartu ritase: rumus sama dengan Dashboard Penerimaan (merahActual): Dev. actual tersimpan / qty flow tersimpan, tanpa Dev. DO dan tanpa hitung ulang */
    var qS=Number(r.QTY_FLOW)||0, dS=r.DEV_ACT===''||r.DEV_ACT==null?null:Number(r.DEV_ACT); if(qS&&dS!=null&&isFinite(dS)&&Math.abs(dS/qS)>FAME.dev){ P.rit++; P.ritQ+=qS; } if(r.APPROVAL_GL) P.apr++; if(c.b!=null&&c.b>FAME.ok) P.b60++;
    P.sup[r.SUP]=(P.sup[r.SUP]||0)+q; if(da!=null&&!isNaN(da)){ var sd=P.supDev[r.SUP]||(P.supDev[r.SUP]={d:0,q:0}); sd.d+=da; sd.q+=q; } P.tdn[r.STORAGE]=(P.tdn[r.STORAGE]||0)+q; });
  var T={q:0,n:trf.length,d:0,qd:0,red:0,calc:0,apr:0,noJalur:0};
  trf.forEach(function(r){ var q=trfQty(r), d=trfDev(r); T.q+=q; if(r.APPROVAL_GL) T.apr++; if(!r.JALUR) T.noJalur++; if(d!==''){ T.calc++; T.d+=d; T.qd+=q; if(q&&Math.abs(d/q)>lim) T.red++; } });
  var out=R.perFt.reduce(function(a,f){return a+f.flow;},0), gt=R.perFt.reduce(function(a,f){return a+f.ground;},0);
  var devStock=R.mov.reduce(function(a,m){return a+(m.dev===''||m.dev==null?0:Number(m.dev));},0);
  // jalur
  var J={}; JALUR_ALL.forEach(function(j){ J[j]={n:0,q:0,d:0,qd:0,jmp:0,jr:0}; });
  jalRows(pen,trf,null).forEach(function(t){ var g=J[t.j]; if(!g) return; g.n++; g.q+=t.q||0; if(t.dev!==''){ g.d+=t.dev; g.qd+=t.q||0; } if(t.jump){ g.jmp++; if(!t.rev) g.jr++; } });
  var pc=function(d,q){ if(!q) return '<span class="mu">-</span>'; var p=d/q; return '<span class="'+(Math.abs(p)>lim?'neg':'')+'">'+fpct(p)+'</span>'; };
  var preP=R.pre, hasPre=preP.days>0;
  /* TV part (F.dsParts.kp): the old six tiles, unchanged numbers */
  var kp='<div class="kpis ds-k">'+
    kpi('Penerimaan',n0(P.q)+' L',P.n+' DO · '+Object.keys(P.sup).length+' transportir')+
    kpi('Pengeluaran FT',n0(out)+' L','flowmeter'+(gt?' · groundtest '+n0(gt):''))+
    kpi('Transfer stock',n0(T.q)+' L',T.n+' transfer'+(T.red?' · '+T.red+' > 0,30%':''))+
    kpi('Deviasi penerimaan',P.qa?fpct(P.da/P.qa):'-',(P.qa?dev(Math.round(P.da))+' L':'')+(P.red?' · '+P.red+' DO > 0,30%':''),P.qa&&Math.abs(P.da/P.qa)>lim?'bad':'')+
    kpi('Deviasi stock',dev(Math.round(devStock))+' L','sounding − stock adm. akhir periode',Math.abs(devStock)>1?'':'ok')+
    kpi('Presisi SS6 vs SAP',hasPre?preP.ok+' / '+preP.days+' hari':'-',hasPre?'GAP '+n0(Math.round(preP.ss6-preP.sap))+' L · '+preP.nUnits+' unit selisih':'belum ada data SS6/SAP',hasPre&&preP.ok===preP.days?'ok':hasPre?'bad':'')+'</div>';
  // chart harian
  var chS=null, ch='';
  if(R.days.length>1){ var lab=R.days.map(function(d){return String(+d.slice(8,10));});
    chS=[{name:'Penerimaan',cls:'ch-sin',vals:R.inDay},{name:'Pengeluaran (shift 1 + 2)',cls:'ch-sout',vals:R.outDay.map(function(x){return (x[0]||0)+(x[1]||0);})}];
    ch=svgBars(lab,chS,{noLegend:1}); }
  var supR=Object.keys(P.sup).map(function(k){return {l:k,v:P.sup[k]};}).sort(function(a,b){return b.v-a.v;}), mxS=supR.length?supR[0].v:0; supR.forEach(function(r){r.max=mxS;});
  var ftR=R.perFt.map(function(f){return {l:f.kode,v:f.flow};}).sort(function(a,b){return b.v-a.v;}), mxF=ftR.length?ftR[0].v:0; ftR.forEach(function(r){r.max=mxF;});
  var supH=supR.length?hBars(supR,function(r){ var sd=P.supDev[r.l]; return n0(r.v)+' L'+(sd&&sd.q?' <small class="'+(Math.abs(sd.d/sd.q)>lim?'neg':'mu')+'">'+fpct(sd.d/sd.q)+'</small>':''); },function(){return 'ch-sin';}):uiEmpty('Belum ada penerimaan','Tidak ada DO pada periode ini.');
  var tdnH=Object.keys(P.tdn).length?'<div class="ds-tdn">'+Object.keys(P.tdn).sort().map(function(k){return '<span>'+esc(k)+' <b>'+n0(P.tdn[k])+'</b></span>';}).join('')+'</div>':'';
  var two='<div class="ds-2"><div class="card"><h3><span>Total penerimaan per transportir</span><small class="mu">'+n0(P.q)+' L</small></h3><div class="ds-pad">'+supH+tdnH+'</div></div>'+
    '<div class="card"><h3><span>Pengeluaran per FT</span><small class="mu">'+n0(out)+' L</small></h3><div class="ds-pad ds-scroll">'+(ftR.length?hBars(ftR,function(r){return n0(r.v)+' L';},function(){return 'ch-sout';}):uiEmpty('Belum ada pengeluaran',''))+'</div></div></div>';
  var jt='<div class="card"><h3><span>Deviasi jalur</span></h3><div class="tbl-wrap"><table class="dense"><thead><tr><th>Jalur</th><th>Flow</th><th>Qty (L)</th><th>Deviasi (L)</th><th>%</th><th>Loncat flow</th></tr></thead><tbody>'+
    Object.keys(J).filter(function(j){ return FCjalurShow(j,J[j].n); }).map(function(j){ var g=J[j]; return '<tr class="clk" data-j="'+esc(j)+'"><td><b>'+esc(j)+'</b></td><td class="c">'+g.n+'</td><td class="r num">'+n0(g.q)+'</td><td class="r">'+(g.qd?fdev(Math.round(g.d)):'<span class="mu">-</span>')+'</td><td class="c">'+pc(g.d,g.qd)+'</td><td class="c">'+(g.jmp?'<span class="bq '+(g.jr?'bad':'warn')+'">'+g.jmp+(g.jr?' ('+g.jr+' tanpa revisi)':'')+'</span>':'<span class="mu">0</span>')+'</td></tr>'; }).join('')+'</tbody></table></div></div>';
  var fr=(R.flow&&R.flow.rows||[]).filter(function(r){return r.qtyFlow!==''||r.ss6;});
  var ft='<div class="card"><h3><span>Deviasi flowmeter vs SS6 / SAP</span></h3><div class="tbl-wrap ds-scroll"><table class="dense"><thead><tr><th>FT</th><th>Qty flow</th><th>SS6</th><th>SAP</th><th>Flow − SS6</th><th>%</th></tr></thead><tbody>'+
    (fr.map(function(r){ var q=r.qtyFlow===''?null:r.qtyFlow-(r.ground||0), d=q==null?null:q-r.ss6; return '<tr><td><b>'+esc(r.ft)+'</b></td><td class="r num">'+(q==null?'-':n0(q))+'</td><td class="r num">'+n0(r.ss6)+'</td><td class="r num">'+n0(r.sap)+'</td><td class="r">'+(d==null?'<span class="mu">-</span>':fdev(Math.round(d)))+'</td><td class="c">'+(d==null?'-':pc(d,r.ss6||q))+'</td></tr>'; }).join('')||'<tr><td colspan="6" class="empty">Belum ada data</td></tr>')+'</tbody></table></div></div>';
  var grp=function(f){ return R.mov.filter(f).sort(function(a,b){return a.kode.localeCompare(b.kode,undefined,{numeric:true});}); };
  var nZr=0, idle=function(m){ return m.jenis!=='MAINTANK'&&!Number(m.terima)&&!Number(m.keluar)&&(m.dev===''||m.dev==null||!Math.round(Number(m.dev))); };
  var mvRow=function(m){ var z=idle(m); if(z) nZr++; return '<tr'+(z?' class="zr"':'')+'><td><b>'+esc(m.kode)+'</b></td><td class="r num">'+n0(m.awal)+'</td><td class="r num">'+n0(m.terima)+'</td><td class="r num">'+n0(m.keluar)+'</td><td class="r num"><b>'+n0(m.akhir)+'</b></td><td class="r num">'+fn0(m.snd)+'</td><td class="r">'+fdev(m.dev===''?'':Math.round(m.dev))+'</td></tr>'; };
  var mvSum=function(L,lab){ var s={a:0,t:0,k:0,z:0,q:0,d:0}; L.forEach(function(m){ s.a+=m.awal; s.t+=m.terima; s.k+=m.keluar; s.z+=m.akhir; if(m.snd!==''&&m.snd!=null) s.q+=Number(m.snd); if(m.dev!==''&&m.dev!=null) s.d+=Number(m.dev); });
    return '<tr class="sub"><td>'+lab+'</td><td class="r num">'+n0(s.a)+'</td><td class="r num">'+n0(s.t)+'</td><td class="r num">'+n0(s.k)+'</td><td class="r num">'+n0(s.z)+'</td><td class="r num">'+n0(s.q)+'</td><td class="r">'+dev(Math.round(s.d))+'</td></tr>'; };
  var gM=grp(function(m){return m.jenis==='MAINTANK';}), gS=grp(function(m){return m.jenis==='FS10';}), gF=grp(function(m){return m.jenis!=='MAINTANK'&&m.jenis!=='FS10';});
  var mvRows=gM.map(mvRow).join('')+(gM.length?mvSum(gM,'Total maintank'):'')+gS.map(mvRow).join('')+gF.map(mvRow).join('')+(gF.length?mvSum(gF,'Total FT'):'')+mvSum(R.mov,'TOTAL SEMUA');
  var zrLab='Tampilkan '+nZr+' storage tanpa gerakan';
  var mv='<div class="card mv-c"><h3><span>Pergerakan stock · '+fdate(R.from)+(R.to!==R.from?' – '+fdate(R.to):'')+'</span>'+(nZr?'<span class="tools"><button type="button" class="btn ghost sm" data-zr="'+zrLab+'">'+zrLab+'</button></span>':'')+'</h3><div class="tbl-wrap"><table class="dense"><thead><tr><th>Storage</th><th>Stock awal</th><th>Terima</th><th>Keluar</th><th>Stok administrasi</th><th>Stok aktual sounding</th><th>Selisih</th></tr></thead><tbody>'+
    mvRows+'</tbody></table></div></div>';
  // alert: h = the full line (TV and the folded list); d/u/x = the short screen line
  var al=[], sh=function(k){ return sdate(String(k||'').slice(0,10)); };
  pen.forEach(function(r){ var c=recvCalc(r), q=r.QTY_FLOW!==''&&r.QTY_FLOW!=null?Number(r.QTY_FLOW):c.qty, da=r.DEV_ACT!==''&&r.DEV_ACT!=null?Number(r.DEV_ACT):c.devAct;
    if(q&&da!=null&&Math.abs(da/q)>lim) al.push({t:'bad',k:r.APPROVAL_GL?'pen-ap':'pen-na',go:'fu-recv',h:'Penerimaan '+esc(r.NOPOL||'')+' '+esc(r.NO_DOKUMEN||'')+' · '+fdate(r.TANGGAL)+' deviasi '+fpct(da/q)+(r.APPROVAL_GL?' · approval '+esc(r.APPROVAL_GL):' · tanpa approval'),
      ap:!!r.APPROVAL_GL,d:sh(r.TANGGAL),u:esc(r.NOPOL||r.NO_DOKUMEN||'DO'),x:'penerimaan deviasi '+fpct(da/q)+(r.APPROVAL_GL?' · approval '+esc(r.APPROVAL_GL):' · tanpa approval')});
    if(c.b!=null&&c.b>FAME.ok) al.push({t:'warn',k:'blend',go:'fu-recv',h:'Blend B'+c.b+' · '+esc(r.NOPOL||'')+' '+fdate(r.TANGGAL)+' (densitas @15 '+c.d15.toFixed(1)+')',d:sh(r.TANGGAL),u:esc(r.NOPOL||''),x:'blend B'+c.b+' (densitas @15 '+c.d15.toFixed(1)+')'}); });
  trf.forEach(function(r){ var q=trfQty(r), d=trfDev(r); if(q&&d!==''&&Math.abs(d/q)>lim) al.push({t:'bad',k:r.APPROVAL_GL?'trf-ap':'trf-na',go:'fu-trf',h:'Transfer '+esc(r.DARI)+' → '+esc(r.KE)+' · '+fdate(r.TANGGAL)+' deviasi '+fpct(d/q)+(r.APPROVAL_GL?' · approval '+esc(r.APPROVAL_GL):''),
    ap:!!r.APPROVAL_GL,d:sh(r.TANGGAL),u:esc(r.DARI)+' → '+esc(r.KE),x:'transfer deviasi '+fpct(d/q)+(r.APPROVAL_GL?' · approval '+esc(r.APPROVAL_GL):'')}); });
  Object.keys(J).forEach(function(j){ if(J[j].jr) al.push({t:'bad',k:'jalur',go:'fu-jalur',h:esc(j)+': '+J[j].jr+' loncat flow tanpa revisi',d:'',u:esc(j),x:J[j].jr+' loncat flow tanpa revisi'}); });
  R.snap.forEach(function(o){ if(o.snd===''||o.snd==null) al.push({t:'warn',k:o.jenis==='MAINTANK'?'snd-mt':'snd-ft',go:o.jenis==='MAINTANK'?'fu-snd':'fu-ft',h:esc(o.kode)+' belum ada sounding di '+fdate(R.pos.d)+' shift '+R.pos.s,
    d:sh(R.pos.d),u:esc(o.kode),x:'belum ada sounding shift '+R.pos.s,snd:o}); });
  (R.expired||[]).forEach(function(u){ al.push({t:'warn',k:'kalib',go:'fu-unit',h:'Kalibrasi DT '+esc(u.lambung||'')+' ('+esc(u.nopol)+') EXPIRED sejak '+fdate(u.valid),d:sh(u.valid),u:esc(u.lambung||u.nopol),x:'kalibrasi DT expired'}); });
  var pct1=function(a,b){ return b?(a/b*100).toFixed(1).replace('.',',')+'%':'-'; };
  var alSum='<div class="note"><b>Ringkasan periode '+fdate(R.from)+' – '+fdate(R.to)+'.</b> '+
    'Deviasi transfer: <b>'+n0(T.red)+' dari '+n0(T.calc)+' transfer terhitung ('+pct1(T.red,T.calc)+')</b> di atas toleransi 0,30%; total deviasi terhitung <b>'+dev(Math.round(T.d))+' L</b> dari '+n0(T.qd)+' L flow terhitung. '+
    'Approval GL terisi <b>'+n0(T.apr)+' dari '+n0(T.n)+' transfer</b>; tanpa jalur <b>'+n0(T.noJalur)+'</b>. '+
    'Deviasi penerimaan di atas toleransi: <b>'+n0(P.red)+' dari '+n0(P.n)+' DO ('+pct1(P.red,P.n)+')</b>, approval GL '+n0(P.apr)+' DO; blend di atas ambang '+n0(P.b60)+' DO. '+
    'Perlu dicek, belum tentu BBM hilang.</div>';
  var alH='<div class="card"><h3><span>Perlu perhatian</span><small class="mu">ringkasan + maks. 10 contoh</small></h3>'+alSum+'<div class="ds-al">'+(al.length?al.slice(0,10).map(function(a){ return '<div class="al '+a.t+'"'+(modeOk(a.go)?' data-go="'+a.go+'"':'')+'><i></i><span>'+a.h+'</span></div>'; }).join(''):'<div class="empty">Tidak ada contoh alert pada periode ini</div>')+'</div></div>';
  var PR=dashPresisi();
  F.dsParts={kp:kp,two:two,jt:jt,ft:ft,mv:mv,prTop:PR.top,prBot:PR.bottom,al:alH,alN:al.length,P:P,out:out,T:T};
  if(S.tv||!$('#dsBody')) return;
  /* ---------- phase 3 screen: 4 KPI, 2 charts, 2 top lists, max 5 attention items; the rest folded ---------- */
  var Sm=F.dsSum||{};
  // storages that moved in the period (an idle FT without sounding is not worth a line on the dashboard)
  var act={}; R.mov.forEach(function(m){ if(Number(m.terima)||Number(m.keluar)) act[m.kode]=1; }); R.perFt.forEach(function(f){ if(f.flow>0||f.ground>0) act[f.kode]=1; });
  /* order on screen (display only): deviations without approval, then maintanks below 40%, then approved deviations, then warnings */
  var att=[];
  R.snap.forEach(function(o){ if(o.jenis!=='MAINTANK'||!(o.capValid&&o.admin>=0&&o.cap>0)) return; var p=o.admin/o.cap*100;
    if(o.admin>o.cap) att.push({t:'bad',k:'overcap',r:0,go:'fu-tangki',d:sh(R.pos.d),u:esc(o.kode),x:'stok administrasi '+n0(o.admin)+' L melebihi kapasitas '+n0(o.cap)+' L — perlu dicek'});
    else if(p<40) att.push({t:'warn',k:'low',r:1,go:'fu-tangki',d:sh(R.pos.d),u:esc(o.kode),x:'stock rendah '+Math.round(p)+'% kapasitas'}); });
  att=att.concat(al.filter(function(a){ return !a.snd||a.snd.jenis==='MAINTANK'||act[a.snd.kode]; })
    .map(function(a){ var c={}; for(var k in a) c[k]=a[k]; c.r=a.t==='bad'?(a.ap?2:0):3; return c; }));
  var C=F.dsCut=dashCut(R);
  var pctNeg=function(v){ return '<span class="'+(v<0?'neg':'')+'">'+fpct(v)+'</span>'; };
  var kpH=dashCutH(C)+'<div class="kpis k4 k5">'+
    kpiU('Stok administrasi akhir',n0(Sm.a||0)+' <small class="u">L'+(Sm.sv!=null&&Sm.a?' '+pctNeg(Sm.sd/Sm.a):'')+'</small>','',Sm.sv!=null?'Act '+n0(Sm.sv)+' L · '+dev(Math.round(Sm.sd))+' L':'')+
    kpiU('Penerimaan (quantity flow)',n0(R.utama?R.utama.penerimaan.quantityFlow:P.q),'L','deviasi tera '+(P.qa?pctNeg(P.da/P.qa):'-')+' · Deviasi DO '+(P.qd?pctNeg(P.dd/P.qd):'-'),P.qa&&Math.abs(P.da/P.qa)>lim?'bad':'')+
    kpiU('Ritase di luar ±0,30%',n0(P.rit),'dari '+n0(P.n),P.n?'Dev. actual '+pct1(P.rit,P.n):'belum ada penerimaan',P.rit?'bad':P.n?'ok':'')+
    kpiU('Total Pengeluaran SS6',n0(R.utama?R.utama.pengeluaran.flowFt:out),'L','<small>by Flowmeter</small>')+
    kpiU('Presisi SS6 vs SAP',hasPre?preP.ok+' / '+preP.days:'-',hasPre?'hari':'',hasPre?'Gap '+n0(Math.round(preP.ss6-preP.sap))+' L '+(preP.ss6?fpct((preP.ss6-preP.sap)/preP.ss6):'-'):'belum ada data SS6/SAP',hasPre&&preP.ok===preP.days?'ok':hasPre?'bad':'')+'</div>';
  var kx=$('#dsKpi'); if(kx) kx.innerHTML=kpH;
  var c1=uiCC('Penerimaan vs pengeluaran per hari',fdate(R.from)+(R.to!==R.from?' – '+fdate(R.to):''),chS?chLegend(chS):'',ch||uiEmpty('Grafik harian butuh lebih dari satu hari','Pilih "7 hari" atau "Bulan ini".'));
  var c2=uiCC('Presisi unit per hari','% unit dengan SS6 = SAP · '+(PR.lab||'bulan berjalan'),'',PR.line||uiEmpty('Data presisi belum dimuat',''));
  var devUnits=(R.devSeries||[]).filter(function(u){ return u.out.some(function(v){return v>0;})||u.dev.some(function(v){return v!=null;}); })
    .sort(function(a,b){ var ma=a.jenis==='MAINTANK'?1:0, mb=b.jenis==='MAINTANK'?1:0; return ma-mb||a.kode.localeCompare(b.kode,undefined,{numeric:true}); });
  var devSel=devUnits.filter(function(u){return u.kode===F.dsDevUnit;})[0]||devUnits[0];
  if(devSel) F.dsDevUnit=devSel.kode;
  var devOpts=devUnits.map(function(u){ return '<option value="'+esc(u.kode)+'"'+(devSel&&u.kode===devSel.kode?' selected':'')+'>'+esc(u.kode)+'</option>'; }).join('');
  var comboH=devSel?svgOutDevSplit(R.days,devSel,C):uiEmpty('Belum ada pengeluaran','');
  var top='<div class="grid2">'+
    uiCC('Penerimaan per transportir',n0(P.q)+' L · '+P.n+' DO','',supH+tdnH)+
    uiCC('Pengeluaran + deviasi per hari','dua grafik terpisah · deviasi merah = minus','<select id="dsDevUnit" aria-label="Pilih unit">'+devOpts+'</select>',comboH)+'</div>';
  var attG=uiAttGroups(att);
  var attH='<div class="card att-c"><div class="cc-h"><div><h3>Perlu perhatian</h3><p class="sub">'+att.length+' catatan · '+attG.n+' jenis</p></div></div>'+attG.h+
    (att.length?'<details class="att-more" data-keep="dsAttEx"'+keepOpen('dsAttEx')+'><summary>Lihat contoh catatan</summary>'+uiAtt(att,5)+'</details>':'')+'</div>';
  var ftSt=(F.dsFt||[]).map(function(o){ var dv=o.snd===''||o.snd==null?null:Number(o.snd)-o.admin, z=!act[o.kode]&&!o.admin; return '<tr'+(z?' class="zr"':'')+'><td><b>'+esc(o.kode)+'</b></td><td class="r num">'+n0(o.admin)+'</td><td class="r num">'+fn0(o.snd)+'</td><td class="r">'+(dv==null?'<span class="mu">belum sounding</span>':fdev(Math.round(dv)))+'</td></tr>'; });
  var nFz=(F.dsFt||[]).filter(function(o){ return !act[o.kode]&&!o.admin; }).length, fzLab='Tampilkan '+nFz+' storage kosong tanpa gerakan';
  var ftH=ftSt.length?'<div class="card mv-c"><h3><span>Stock FT dan FS10 · posisi</span><span class="tools"><small class="mu">maintank '+n0(Sm.mt)+' · FS10 '+n0(Sm.fs10)+' · FT '+n0(Sm.ft)+' L</small>'+(nFz?'<button type="button" class="btn ghost sm" data-zr="'+fzLab+'">'+fzLab+'</button>':'')+'</span></h3><div class="tbl-wrap ds-scroll"><table class="dense"><thead><tr><th>Storage</th><th>Stok administrasi</th><th>Stok aktual sounding</th><th>Selisih</th></tr></thead><tbody>'+ftSt.join('')+'</tbody></table></div></div>':'';
  var fold='<details class="fold" data-keep="dsFold" data-pr-open'+keepOpen('dsFold')+'><summary>Detail periode<small>alert, stock FT, jalur, flowmeter, mutasi stock, presisi</small></summary>'+
    alSum+ftH+'<div class="grid2">'+jt+ft+'</div>'+mv+(PR.kp||'')+(PR.barsC||'')+PR.bottom+
    (al.length?'<details class="mini" data-keep="dsAlAll" data-pr-open'+keepOpen('dsAlAll')+'><summary>Semua '+al.length+' catatan alert</summary><div class="ds-al">'+al.map(function(a){ var go=a.go&&modeOk(a.go); return '<div class="al '+a.t+(go?' clk':'')+'"'+(go?' data-att-go="'+a.go+'" role="button" tabindex="0"':'')+'><i></i><span>'+a.h+'</span></div>'; }).join('')+'</div></details>':'')+'</details>';
  var ftChart='<div class="card cc ftch-card"><div class="cc-h"><div><h3 id="dsFtTitle">REPORT PENGELUARAN FT SHIFT '+(F.dsFtS||1)+'</h3><p class="sub" id="dsFtSub"></p></div>'+
    '<div class="ftch-tools"><span class="lg"><span><i class="ftch-a"></i>Pengisian Awal Shift</span><span><i class="ftch-t"></i>Pengisian Tengah Hari</span></span>'+
    '<input type="date" id="dsFtD" value="'+(F.dsFtD||fuToday())+'" aria-label="Tanggal report pengeluaran FT">'+
    '<select id="dsFtS" aria-label="Shift report pengeluaran FT"><option value="1"'+(Number(F.dsFtS||1)===1?' selected':'')+'>Shift 1</option><option value="2"'+(Number(F.dsFtS||1)===2?' selected':'')+'>Shift 2</option></select>'+
    '<span class="chip ok">NORMAL</span></div></div><div class="cc-b" id="dsFtChart"></div></div>';
  var stChart='<div class="card cc ftch-card"><div class="cc-h"><div><h3 id="dsStTitle">STOK TANGKI FT SHIFT '+(F.dsStS||1)+'</h3><p class="sub" id="dsStSub"></p></div>'+
    '<div class="ftch-tools"><span class="chip warn" id="dsStTmp" style="display:none">Sementara — data belum lengkap</span><span class="lg"><span><i class="fts-ci"></i>Closing stock</span><span><i class="fts-a"></i>Actual sounding</span></span>'+
    '<input type="date" id="dsStD" value="'+(F.dsStD||fuToday())+'" aria-label="Tanggal stok tangki FT">'+
    '<select id="dsStS" aria-label="Shift stok tangki FT"><option value="1"'+(Number(F.dsStS||1)===1?' selected':'')+'>Shift 1</option><option value="2"'+(Number(F.dsStS||1)===2?' selected':'')+'>Shift 2</option></select>'+
    '</div></div><div class="cc-b" id="dsStChart"></div></div>';
  $('#dsBody').innerHTML='<div class="grid2">'+c1+c2+'</div>'+ftChart+stChart+top+attH+fold;
  var fd=$('#dsFtD'), fs=$('#dsFtS'); if(fd) fd.onchange=function(){ F.dsFtD=this.value; dashFtChart(); }; if(fs) fs.onchange=function(){ F.dsFtS=Number(this.value); dashFtChart(); }; dashFtChart();
  var sd=$('#dsStD'), ss=$('#dsStS'); if(sd) sd.onchange=function(){ F.dsStD=this.value; dashFtStockChart(); }; if(ss) ss.onchange=function(){ F.dsStS=Number(this.value); dashFtStockChart(); }; dashFtStockChart();
  $('#dsBody').querySelectorAll('[data-go]').forEach(function(b){ b.onclick=function(){ goPage(b.dataset.go); }; });
  var du=$('#dsDevUnit'); if(du) du.onchange=function(){ F.dsDevUnit=this.value; dashBody(R); };
  $('#dsBody').querySelectorAll('tr[data-u]').forEach(function(tr){ if(!modeOk('tp-1')) return; tr.onclick=function(){ goPage('tp-1'); }; });
  $('#dsBody').querySelectorAll('tr[data-j]').forEach(function(tr){ if(!modeOk('fu-jalur')) return; tr.onclick=function(){ F.jlSel=tr.dataset.j; F.jlRng=[R.from,R.to]; goPage('fu-jalur'); }; });
}
/* presisi SS6 vs SAP bulan berjalan (MTD), dari data presisi yang sudah dimuat */
function dashPresisi(){
  if(!S.data||!S.D) return {top:'<div class="dash-sec">PRESISI SS6 vs SAP · MTD</div><div class="card"><div class="empty">Memuat data presisi…</div></div>',bottom:''};
  var M=S.data.month, cur=M===fuMonth(), last=cur?Math.min(S.N,+fuToday().slice(8,10)):S.N, lab=monthName(M);
  var T={s:0,a:0,trx:0,act:0,ok:0,uAct:0,uOk:0}, trend=[], dl=[], vs=[], va=[];
  for(var d=1; d<=last; d++){ var x=S.D[d]; if(!x) continue; var has=!!(x.s||x.a||x.trx);
    T.s+=x.s; T.a+=x.a; T.trx+=x.trx; var act=0,ok=0;
    S.U.forEach(function(u){ var v=u.days[d]; if(v&&(v[0]||v[1])){ act++; if(Math.round(v[0]-v[1])===0) ok++; } });
    T.uAct+=act; T.uOk+=ok; if(has){ T.act++; if(Math.round(x.s-x.a)===0) T.ok++; trend.push({gs:String(d),pct:act?ok/act:1,ok:ok,act:act}); }
    dl.push(String(d)); vs.push(x.s); va.push(x.a); }
  var pu=T.uAct?T.uOk/T.uAct:0;
  F.dsPu={pu:pu,ok:T.uOk,act:T.uAct,dOk:T.ok,dAct:T.act,gap:T.s-T.a};
  var U=S.U.map(function(u){ var s=0,a=0,bad=0,act=0; for(var d=1;d<=last;d++){ var v=u.days[d]; if(!S.D[d]||!S.D[d].a) continue;   // hari yang SAP-nya belum diupload tidak dihitung problem
      if(v&&(v[0]||v[1])){ s+=v[0]; a+=v[1]; act++; if(Math.round(v[0]-v[1])!==0) bad++; } } return {c:u.c,j:u.j,o:u.o,s:s,a:a,bad:bad,act:act}; })
    .filter(function(u){return u.bad;}).sort(function(a,b){ return Math.abs(b.s-b.a)-Math.abs(a.s-a.a); });
  var FT=S.F.filter(function(g){return !g.mt;}).map(function(g){ var s=0,a=0,act=0,ok=0; for(var d=1;d<=last;d++){ var v=g.days[d]; if(v&&(v[0]||v[1])){ s+=v[0]; a+=v[1]; act++; if(Math.round(v[0]-v[1])===0) ok++; } }
    return {gs:g.gs,s:s,a:a,act:act,ok:ok,pct:act?ok/act:0}; }).filter(function(g){return g.act;});
  var kpB='<div class="ds-pr"><div class="card ds-dn">'+svgDonut(pu,'UNIT PRESISI')+'<div class="ds-dn-t"><b>'+(pu*100).toFixed(1).replace('.',',')+'%</b><span>'+T.uOk+' dari '+T.uAct+' input unit presisi</span></div></div>'+
      '<div class="kpis ds-pk">'+kpi('Total SS6',n0(T.s)+' L',n0(T.trx)+' transaksi')+kpi('Total SAP',n0(T.a)+' L',T.s?((T.a/T.s)*100).toFixed(2).replace('.',',')+'% dari SS6':'-')+
        kpi('GAP SS6 − SAP',n0(Math.round(T.s-T.a))+' L','',Math.round(T.s-T.a)===0?'ok':'bad')+kpi('Hari presisi',T.ok+' / '+T.act,'hari dengan data',T.act&&T.ok===T.act?'ok':'bad')+
        kpi('Unit problem',String(U.length),'unit masih selisih',U.length?'bad':'ok')+kpi('Input unit',n0(T.uAct),'unit × hari')+'</div></div>';
  var line=svgLinePct(trend), barsC='<div class="card"><h3><span>SS6 vs SAP per hari</span></h3><div class="ds-ch">'+svgBars(dl,[{name:'SS6',cls:'ch-s2',vals:vs},{name:'SAP',cls:'ch-s4',vals:va}])+'</div></div>';
  var top='<div class="dash-sec">PRESISI SS6 vs SAP · MTD 1–'+last+' '+esc(lab.toUpperCase())+'</div>'+kpB+
    '<div class="ds-2"><div class="card"><h3><span>% presisi unit per hari</span></h3><div class="ds-ch">'+line+'</div></div>'+barsC+'</div>';
  var bottom='<div class="ds-2"><div class="card"><h3><span>Presisi per FT · MTD</span><small class="mu">'+FT.length+' FT</small></h3><div class="tbl-wrap ds-scroll"><table class="dense"><thead><tr><th>FT</th><th>SS6</th><th>SAP</th><th>GAP</th><th>Hari presisi</th><th>%</th></tr></thead><tbody>'+
      (FT.map(function(g){ return '<tr><td><b>'+esc(g.gs)+'</b></td><td class="r num">'+n0(g.s)+'</td><td class="r num">'+n0(g.a)+'</td><td class="r">'+fdev(Math.round(g.s-g.a))+'</td><td class="c">'+g.ok+' / '+g.act+'</td><td class="c"><b class="t-'+ppTone(g.pct)+'">'+(g.pct*100).toFixed(1).replace('.',',')+'%</b></td></tr>'; }).join('')||'<tr><td colspan="6" class="empty">Belum ada data</td></tr>')+'</tbody></table></div></div>'+
    '<div class="card"><h3><span>Unit masih problem presisi</span><small class="mu">'+U.length+' unit</small></h3><div class="tbl-wrap ds-scroll"><table class="dense"><thead><tr><th>Unit</th><th>Owner</th><th>SS6</th><th>SAP</th><th>GAP</th><th>Hari selisih</th></tr></thead><tbody>'+
      (U.slice(0,100).map(function(u){ return '<tr class="clk" data-u="'+esc(u.c)+'"><td class="mono"><b>'+esc(u.c)+'</b><br><small class="mu">'+esc(u.j)+'</small></td><td>'+esc(u.o)+'</td><td class="r num">'+n0(u.s)+'</td><td class="r num">'+n0(u.a)+'</td><td class="r">'+fdev(Math.round(u.s-u.a))+'</td><td class="c"><span class="bq bad">'+u.bad+'</span> / '+u.act+'</td></tr>'; }).join('')||'<tr><td colspan="6" class="empty">Semua unit presisi 👍</td></tr>')+'</tbody></table></div></div></div>';
  return {top:top,bottom:bottom,kp:kpB,barsC:barsC,line:line,lab:'MTD 1–'+last+' '+lab};
}
/* ================== MODE TV: dashboard layar penuh, ganti halaman otomatis ================== */
var TV={pg:0,tm:null,rf:null,ck:null,mv:null,fs:false,lock:null,pages:[],paused:false};
var TV_DUR=20, TV_REFRESH=5*60*1000;
function tvOpen(){
  if(S.tv) return; S.tv=true; TV.pg=0; TV.paused=false;
  var photo=($('#login')&&$('#login').style.getPropertyValue('--lg-photo'))||'none';
  var logo=$('#lgLogo')?$('#lgLogo').src:'', stripe=$('.lg-stripe')?$('.lg-stripe').outerHTML:'';
  var d=document.createElement('div'); d.id='tv'; d.style.setProperty('--lg-photo',photo);
  d.innerHTML='<div class="tv-bg"></div><div class="tv-shade"></div>'+stripe+
    '<header class="tv-top"><div class="tv-br"><img src="'+logo+'" alt=""><div><b>PT PUTRA PERKASA ABADI</b><small>Site PT Borneo Indobara</small></div></div>'+
      '<div class="tv-ttl"><b id="tvT">FUELCENTER</b><small id="tvS"></small></div>'+
      '<div class="tv-clk"><span class="tv-live"><i></i>LIVE</span><div><b id="tvClk">--:--</b><small id="tvDt"></small></div></div></header>'+
    '<main class="tv-stage" id="tvStage"></main>'+
    '<footer class="tv-foot"><div class="tv-fc"><b>Fuel<em>Center</em></b><span>ONE PLATFORM FOR ALL SOLUTIONS</span></div><div class="tv-dots" id="tvDots"></div>'+
      '<div class="tv-prog"><i id="tvProg"></i></div><small id="tvUpd">Memuat…</small></footer>'+
    '<div class="tv-ctl"><button id="tvPrev" title="Sebelumnya (←)">‹</button><button id="tvPause" title="Jeda (spasi)">❚❚</button><button id="tvNext" title="Berikutnya (→)">›</button><button id="tvX" title="Keluar (Esc)">✕</button></div>';
  document.body.appendChild(d); document.body.classList.add('tv-on');
  $('#tvX').onclick=tvClose; $('#tvNext').onclick=function(){ tvGo(TV.pg+1); }; $('#tvPrev').onclick=function(){ tvGo(TV.pg-1); };
  $('#tvPause').onclick=tvPause;
  d.onmousemove=function(){ d.classList.add('tv-mv'); clearTimeout(TV.mv); TV.mv=setTimeout(function(){ d.classList.remove('tv-mv'); },2500); };
  document.addEventListener('keydown',tvKey); document.addEventListener('fullscreenchange',tvFsChg); window.addEventListener('resize',tvFitAll);
  var el=document.documentElement; if(el.requestFullscreen) el.requestFullscreen().then(function(){ TV.fs=true; }).catch(function(){});
  try{ if(navigator.wakeLock) navigator.wakeLock.request('screen').then(function(l){ TV.lock=l; }).catch(function(){}); }catch(e){}
  tvClock(); TV.ck=setInterval(tvClock,1000);
  tvLoad(true); TV.rf=setInterval(function(){ tvLoad(false); },TV_REFRESH);
}
function tvClose(){
  if(!S.tv) return; S.tv=false; clearTimeout(TV.tm); clearInterval(TV.rf); clearInterval(TV.ck); clearTimeout(TV.mv);
  document.removeEventListener('keydown',tvKey); document.removeEventListener('fullscreenchange',tvFsChg); window.removeEventListener('resize',tvFitAll);
  try{ if(TV.lock) TV.lock.release(); }catch(e){} TV.lock=null;
  var d=$('#tv'); if(d) d.remove(); document.body.classList.remove('tv-on');
  if(document.fullscreenElement&&document.exitFullscreen) document.exitFullscreen().catch(function(){}); TV.fs=false;
  if(S.page==='dash') dashRender();
}
function tvFsChg(){ if(TV.fs&&!document.fullscreenElement) tvClose(); }
function tvKey(e){ if(!S.tv) return; if(e.key==='Escape') tvClose(); else if(e.key==='ArrowRight') tvGo(TV.pg+1); else if(e.key==='ArrowLeft') tvGo(TV.pg-1); else if(e.key===' '){ e.preventDefault(); tvPause(); } }
function tvPause(){ TV.paused=!TV.paused; var b=$('#tvPause'); if(b) b.textContent=TV.paused?'▶':'❚❚'; var d=$('#tv'); if(d) d.classList.toggle('tv-paused',TV.paused); if(!TV.paused) tvGo(TV.pg+1); else clearTimeout(TV.tm); }
function tvClock(){ var n=new Date(), p=function(x){return (x<10?'0':'')+x;}; var c=$('#tvClk'); if(!c) return;
  c.textContent=p(n.getHours())+':'+p(n.getMinutes()); $('#tvDt').textContent=n.toLocaleDateString('id-ID',{weekday:'long',day:'numeric',month:'long',year:'numeric'}); }
function tvLoad(first){
  var t=fuToday(), jobs=[runC('apiDashboard',S.token,t,t)];
  if(!first&&S.data) jobs.push(run('apiMonthData',S.token,S.data.month).then(function(d){ S.data=d; prepare(); }).catch(function(){}));
  Promise.all(jobs).then(function(x){ if(!S.tv) return; var R=x[0]; F.tvR=R; dashHead(R); dashBody(R); tvBuild();
    var n=new Date(); $('#tvUpd').textContent='Update '+(n.getHours()<10?'0':'')+n.getHours()+':'+(n.getMinutes()<10?'0':'')+n.getMinutes()+' · refresh tiap 5 menit';
    if(first) tvGo(0); else tvShow(TV.pg,true);
  }).catch(function(e){ var u=$('#tvUpd'); if(u) u.textContent='Gagal memuat: '+(e&&e.message||e)+' · coba lagi 5 menit'; if(first) $('#tvStage').innerHTML='<div class="empty">Gagal memuat dashboard</div>'; });
}
function tvBuild(){
  var P=F.dsParts||{}, Sm=F.dsSum||{}, Pu=F.dsPu, R=F.tvR;
  var feat=$('.lg-feat')?$('.lg-feat').outerHTML:'', wm=$('.lg-wm')?$('.lg-wm').outerHTML:'', hd=$('.lg-head')?$('.lg-head').outerHTML:'';
  var tile=function(l,v,u,s,c){ return '<div class="tv-k '+(c||'')+'"><small>'+l+'</small><b>'+v+(u?' <i>'+u+'</i>':'')+'</b><span>'+s+'</span></div>'; };
  var hero='<div class="tv-hero"><div class="tv-hl">'+wm+hd+feat+'</div><div class="tv-hk">'+
    tile('Total stock administrasi',n0(Sm.a||0),'L',Sm.sv!=null?'Sounding aktual '+n0(Sm.sv)+' L':'Maintank '+n0(Sm.mt||0)+' · FT '+n0(Sm.ft||0))+
    tile('Coverage stock',Sm.valid===false?'Tidak valid':(Sm.cov||0).toFixed(1).replace('.',','),Sm.valid===false?'':'hari',Sm.valid===false?esc(Sm.invalidNote||'tidak valid, stok & kapasitas belum resmi'):'Pemakaian '+n0(R&&R.cfg?R.cfg.pakai:0)+' L / hari','cv-'+(Sm.valid===false?'bad':(Sm.cc||'')))+
    tile('Estimasi plan order',Sm.valid===false?'Tidak valid':n0(Sm.plan||0),Sm.valid===false?'':'L',Sm.valid===false?esc(Sm.invalidNote||'tidak valid, stok & kapasitas belum resmi'):'Ruang kosong maintank + pengeluaran shift 1','red')+
    tile('Presisi unit MTD',Pu?(Pu.pu*100).toFixed(1).replace('.',','):'-','%',Pu?Pu.ok+' dari '+Pu.act+' input unit presisi':'Belum ada data SS6/SAP')+
    tile('Penerimaan hari ini',n0(P.P?P.P.q:0),'L',(P.P?P.P.n:0)+' DO')+
    tile('Pengeluaran FT hari ini',n0(P.out||0),'L','Transfer '+n0(P.T?P.T.q:0)+' L')+
    '</div></div>';
  var pos=Sm.pos?'Posisi '+fdate(Sm.pos.d)+' · Shift '+Sm.pos.s:'';
  TV.pages=[{t:'FUELCENTER',s:'Mengelola seluruh aktivitas Fuel lebih mudah, cepat dan terintegrasi',h:hero,d:14,hero:1},
    {t:'POSISI STOCK',s:pos,h:F.dsHeadH||''},
    {t:'ANALISA HARI INI',s:fdate(fuToday()),h:(P.kp||'')+(P.two||'')},
    {t:'PRESISI SS6 vs SAP',s:'Month to date',h:P.prTop||''},
    {t:'PRESISI PER FT & UNIT PROBLEM',s:'Month to date',h:P.prBot||''},
    {t:'DEVIASI JALUR & FLOWMETER',s:fdate(fuToday()),h:'<div class="ds-2">'+(P.jt||'')+(P.ft||'')+'</div>'},
    {t:'PERGERAKAN STOCK',s:fdate(fuToday()),h:P.mv||''},
    {t:'PERLU PERHATIAN',s:(P.alN||0)+' catatan',h:P.al||''}].filter(function(p){ return p.h; });
  $('#tvDots').innerHTML=TV.pages.map(function(p,i){ return '<i data-i="'+i+'" title="'+esc(p.t)+'"></i>'; }).join('');
  $('#tvDots').onclick=function(e){ var i=e.target.closest('i'); if(i) tvGo(+i.dataset.i); };
}
function tvGo(i){ var n=TV.pages.length; if(!n) return; TV.pg=((i%n)+n)%n; tvShow(TV.pg,false); }
function tvShow(i,quiet){
  var p=TV.pages[i], st=$('#tvStage'); if(!p||!st) return; clearTimeout(TV.tm);
  $('#tvT').textContent=p.t; $('#tvS').textContent=p.s||'';
  [].forEach.call($('#tvDots').children,function(x,k){ x.classList.toggle('on',k===i); });
  var old=st.querySelector('.tv-pg:not(.out)'), pg=document.createElement('div'); pg.className='tv-pg'+(p.hero?' tv-pg-h':'')+(quiet?' q':'');
  pg.innerHTML='<div class="tv-in">'+p.h+'</div>'; st.appendChild(pg); tvFit(pg);
  if(old){ old.classList.add('out'); setTimeout(function(){ if(old.parentNode) old.remove(); },700); }
  var dur=(p.d||TV_DUR), bar=$('#tvProg'); bar.style.animation='none'; void bar.offsetWidth; bar.style.animation=TV.paused?'none':'tvp '+dur+'s linear forwards';
  if(!TV.paused) TV.tm=setTimeout(function(){ tvGo(TV.pg+1); },dur*1000);
}
function tvFit(pg){ var st=$('#tvStage'), W=st.clientWidth, H=st.clientHeight, inn=pg.firstChild, s=Math.min(1.7,W/(pg.classList.contains('tv-pg-h')?1680:1150));
  for(; s>0.4; s-=0.05){ inn.style.width=(W/s)+'px'; if(inn.scrollHeight*s<=H) break; }
  inn.style.transform='scale('+s.toFixed(3)+')'; var h=inn.scrollHeight*s; inn.style.marginTop=Math.max(0,(H-h)/(pg.classList.contains('tv-pg-h')?2:3))+'px'; }
function tvFitAll(){ var st=$('#tvStage'); if(st) st.querySelectorAll('.tv-pg').forEach(tvFit); }
function dashCfg(c){
  var prov=c.validity&&(!c.validity.pakaiResmi||!c.validity.kapasitasResmi)?'<div class="note">Pemakaian/kapasitas masih default, belum resmi. Coverage dan plan order tidak valid sampai nilai resmi disimpan di sini.</div>':'';
  modal('SETTING DASHBOARD',prov+'<div class="tf"><div class="tf-sec"><div class="tf-lb">Coverage</div>'+fldH('dcP','Pemakaian rata-rata per hari (liter)',c.pakai,{num:1})+'</div>'+
    '<div class="tf-sec"><div class="tf-lb">Kapasitas maintank (liter)</div><div class="tf-g3">'+Object.keys(c.cap).sort().map(function(k){ return fldH('dcC_'+k,k,c.cap[k],{num:1}); }).join('')+'</div></div></div>',
    '<button class="btn ghost" data-close>Batal</button><span class="sp"></span><button class="btn" id="dcS">Simpan</button>');
  $('#modalRoot .modal').classList.add('m-sm');
  $('#dcS').onclick=function(){ var b=this, cap={}; Object.keys(c.cap).forEach(function(k){ cap[k]=num($('#dcC_'+k).value); }); b.disabled=true;
    run('apiDashCfgSave',S.token,{pakai:num($('#dcP').value),cap:cap}).then(function(){ closeModal(); toast('Setting tersimpan'); dashRender(); }).catch(function(e){ b.disabled=false; fail(e); }); };
}

/* ================== FUEL: STATE & HELPER ================== */
var F={init:null};
function fuInit(){ if(F.init) return Promise.resolve(F.init); return run('apiFuelInit',S.token).then(function(r){F.init=r; try{applyJalur(r);}catch(e){} try{roleHide();}catch(e){} return r;}); }   // roleHide ulang: roleAsli baru diketahui setelah init
function fuToday(){ return (F.init&&F.init.today)||new Date(Date.now()+8*3600e3).toISOString().slice(0,10); }   // fallback tanggal WITA, bukan UTC
function fuMonth(){ return fuToday().slice(0,7); }
function fuPrevDay(k){ var d=new Date(k+'T00:00:00Z'); d.setUTCDate(d.getUTCDate()-1); return d.toISOString().slice(0,10); }
function fv(v){ return v===''||v==null?'':v; }
function fn0(v){ return v===''||v==null?'<span class="mu">-</span>':n0(v); }
function fn(v){ var x=Number(v); return isFinite(x)?x:0; }
function fdev(v){ return v===''||v==null?'<span class="mu">-</span>':dev(v); }
function fpct(v){ return v===''||v==null||!isFinite(v)?'-':(v*100).toFixed(2).replace('.',',')+'%'; }
function fdate(k){ if(!k) return ''; var d=new Date(k+'T00:00:00'); return d.toLocaleDateString('id-ID',{weekday:'short',day:'2-digit',month:'short',year:'numeric'}); }
function num(v){ if(v===''||v==null) return ''; var s=String(v).trim().replace(/\s/g,''); if(s==='') return '';
  if(s.indexOf('.')>=0&&s.indexOf(',')>=0){ s= s.lastIndexOf(',')>s.lastIndexOf('.') ? s.replace(/\./g,'').replace(',','.') : s.replace(/,/g,''); }
  else if(s.indexOf(',')>=0){ s=/^-?\d{1,3}(,\d{3})+$/.test(s)?s.replace(/,/g,''):s.replace(',','.'); }
  var n=Number(s); return isNaN(n)?'':n; }
function stoList(f){ return (F.init.storages||[]).filter(f||function(){return true;}); }
function opt(list,sel){ return list.map(function(x){var v=Array.isArray(x)?x[0]:x,l=Array.isArray(x)?x[1]:x;return '<option value="'+esc(v)+'"'+(String(v)===String(sel)?' selected':'')+'>'+esc(l)+'</option>';}).join(''); }
function allCodes(){ return mtCodes().concat(ftCodes(false)); }
function optGroups(sel){
  var g=function(label,codes){ return codes.length?'<optgroup label="'+label+'">'+opt(codes,sel)+'</optgroup>':''; };
  var codesOf=function(f){ return stoList(f).map(function(s){return s.kode;}); };
  var mt=mtCodes(), ft=codesOf(function(s){return s.jenis!=='MAINTANK'&&s.aktif;});   // FS10 + Fuel Trucks together
  var known=mt.concat(ft), other=(sel&&known.indexOf(sel)<0)?[sel]:[];   // a value saved earlier (e.g. a storage deactivated since) stays selectable when editing
  return g('Maintank',mt)+g('Fuel Truck (FT) & FS10',ft)+(other.length?g('Lainnya',other):'');
}
function ftCodes(all){ return stoList(function(s){return s.jenis!=='MAINTANK'&&(all||s.aktif);}).map(function(s){return s.kode;}); }
function mtCodes(){ return F.init.maintank; }
function pageH(t,sub,tools){ return '<div class="page-h"><div><h2>'+t+'</h2>'+(sub?'<p>'+sub+'</p>':'')+'</div><div class="tools">'+(tools||'')+'</div></div>'; }
function fuRender(p){
  var el=$('#page'); el.onclick=null; el.innerHTML='<div class="empty">Memuat…</div>';
  if(p==='fu-kelengkapan'){ pgKelengkapan(); return; }
  if(p==='fu-sla-hd'){ pgSlaHd(); return; }
  if(p==='fu-peta-hd'){ pgPetaHd(); return; }
  if(p==='fu-manpower'){ pgManpower(); return; }
  if(p==='fu-peta-hd'){ pgPetaHd(); return; }
  fuInit().then(function(){
    if(S.page!==p) return;
    ({'fu-recv':pgRecv,'fu-tangki':pgTangki,'fu-trf':pgTrf,'fu-trf-fs10':pgTrfFs10,'fu-nonpo':pgNonPo,'fu-ft':pgFtGrid,'fu-rekap-daily':function(){pgRekapDaily();},'fu-snd':pgSnd,'fu-sla':pgSla,'fu-recv-dash':pgRecvDash,'fu-rcv-sum':FCpgRcvSum,'fu-rcv-snd':FCpgRcvSnd,'fu-flow':FCpgFlow,'fu-monpo':pgMonitoringPo,'fu-presisi-recv':pgPresisiRecv,'fu-presisi-trf':pgPresisiTrf,'fu-daily':pgFDaily,'fu-refuel-report':pgRefuelReport,'fu-belum-terkirim':pgBelumTerkirim,'fu-sarana':function(){pgSarana();},'fu-closing':pgFClosing,'fu-cleanliness':pgCleanliness,'fu-discrepancy':pgDiscrepancyFuel,'fu-stock-bib':function(){pgStockBib();},'fu-flowmeter-ft':function(){pgFlowmeterFt();},'fu-sla-a2b-track':function(){pgSlaKategori('fu-sla-a2b-track');},'fu-sla-a2b-wheel':function(){pgSlaKategori('fu-sla-a2b-wheel');},'fu-sla-a2s':function(){pgSlaKategori('fu-sla-a2s');},'fu-sla-non-a2b':function(){pgSlaKategori('fu-sla-non-a2b');},'fu-sla-sarana':function(){pgSlaKategori('fu-sla-sarana');},'fu-stock':pgFStock,'fu-simulasi':pgSimulasi,'fu-dash-simulasi':pgDashSimulasi,'fu-rkb':pgRkb,'fu-rkb-approval':pgApprovalDokumen,'fu-arsip-ba':pgArsipBa,'fu-rkb-email':pgRkbEmail,'fu-monthly':pgFMonthly,'fu-master':pgFMasterAdm,'fu-unit':pgUnitDT,'fu-jalur':pgJalur,'fu-setting':pgSetting,'fu-users':pgUsers,'fu-db':pgDb})[p]();
  }).catch(fail);
}
function delBtn(table,id,after){ return function(){ confirmBox('Hapus data?','Data dihapus permanen.',function(){
  loading(true,'Menghapus…'); run('apiFuelDelete',S.token,table,id).then(function(){loading(false);toast('Data dihapus');after();}).catch(fail); }); }; }

/* ===== form helper (segmented + field) ===== */
function segH(id,lab,opts,val){ if(val==null) val=Array.isArray(opts[0])?opts[0][0]:opts[0];
  return '<div class="field"><label>'+lab+'</label><div class="seg" data-for="'+id+'">'+opts.map(function(x){var v=Array.isArray(x)?x[0]:x,l=Array.isArray(x)?x[1]:x;
    return '<button type="button" data-v="'+esc(v)+'"'+(String(v)===String(val)?' class="on"':'')+'>'+esc(l)+'</button>';}).join('')+'</div><input type="hidden" id="'+id+'" value="'+esc(val)+'"></div>'; }
function fldH(id,lab,val,o){ o=o||{}; return '<div class="field'+(o.cls?' '+o.cls:'')+'"><label for="'+id+'">'+lab+'</label><input id="'+id+'"'+(o.type?' type="'+o.type+'"':'')+(o.num?' inputmode="decimal"':'')+(o.list?' list="'+o.list+'"':'')+' placeholder="'+esc(o.ph||'')+'" value="'+esc(fv(val))+'"></div>'; }
function pairH(lab,a,b,va,vb){ return '<div class="field pair"><label>'+lab+'</label><div class="pair-in"><input id="'+a+'" inputmode="decimal" placeholder="Depan" value="'+esc(fv(va))+'"><input id="'+b+'" inputmode="decimal" placeholder="Belakang" value="'+esc(fv(vb))+'"></div></div>'; }
$('#modalRoot').addEventListener('click',function(e){ var bt=e.target.closest('.seg[data-for] button'); if(!bt) return; var sg=bt.parentNode;
  sg.querySelectorAll('button').forEach(function(x){x.classList.toggle('on',x===bt);}); var hi=$('#'+sg.dataset.for); if(hi){ hi.value=bt.dataset.v; hi.dispatchEvent(new Event('input',{bubbles:true})); } });

/* ================== RECEIVING ================== */
/* ---- analisa penerimaan: deviasi & densitas @15 (B blend) ---- */
var FAME={b0:835,b100:880,ok:60,red:90,dev:0.003};   // densitas @15°C kg/m³ solar murni (B0) & FAME murni (B100); batas B & deviasi
function recvCalc(r,u){ var n=function(v){var x=num(v);return x===''?null:x;};
  var kap=n(r.KAPASITAS), td=n(r.TERA_DEPAN), tb=n(r.TERA_BELAKANG), sf=n(r.START_FLOW), ef=n(r.END_FLOW);
  var t2d=u?n(u.T2_DEPAN):n(r.T2_DEPAN), t2b=u?n(u.T2_BELAKANG):n(r.T2_BELAKANG), kd=u?n(u.KEP_DEPAN):n(r.KEP_DEPAN), kb=u?n(u.KEP_BELAKANG):n(r.KEP_BELAKANG);
  var o={}; o.selD=td!=null&&t2d!=null?td-t2d:null; o.selB=tb!=null&&t2b!=null?tb-t2b:null; o.sel=o.selD!=null||o.selB!=null?(o.selD||0)+(o.selB||0):null;
  if(kap!=null){ o.vol=(kd&&kb&&o.selD!=null&&o.selB!=null)?kap+(o.selD/kd)*10+(o.selB/kb)*10:kap; }
  o.qty=sf!=null&&ef!=null?ef-sf:null;
  /* tanda ikut server: tera - flow, flow - DO, tera - DO */ o.devAct=o.vol!=null&&o.qty!=null?o.vol-o.qty:null; o.devTeraDo=o.vol!=null&&kap!=null?o.vol-kap:null; o.devDo=o.qty!=null&&kap!=null?o.qty-kap:null;
  o.lost=o.devAct!=null&&o.qty?o.devAct/o.qty:null; o.devDoP=o.devDo!=null&&o.qty?o.devDo/o.qty:null;
  var d=n(r.DENSITY), t=n(r.TEMP);
  if(d!=null&&t!=null){ var g=d<2; o.d15=g?(d+0.00072*(t-15))*1000:d+0.72*(t-15); o.b=Math.round((o.d15-FAME.b0)/(FAME.b100-FAME.b0)*100); }
  return o; }
function bTxt(o){ if(o.b==null) return {c:'',t:'-',s:'Isi density & temp'};
  if(o.b<0) return {c:'warn',t:'< B0',s:'Densitas di bawah solar murni, cek ulang pengukuran'};
  if(o.b>=FAME.red) return {c:'bad',t:'B'+Math.min(o.b,100),s:'B90–B100: indikasi hampir FAME murni, tolak / cek sampel'};
  if(o.b>FAME.ok) return {c:'warn',t:'B'+o.b,s:'Di atas B'+FAME.ok+': warning, cek sampel & dokumen'};
  return {c:'ok',t:'B'+o.b,s:'Masih dalam batas wajar'}; }
function pctTxt(v){ return v==null?'':fpct(v); }
function unitKurang(u){ if(!u) return true;
  var kosong=function(v){ return v===''||v==null||!Number(v); };
  if(kosong(u.T2_DEPAN)||kosong(u.KEP_DEPAN)) return true;              // kompartemen depan wajib
  return kosong(u.T2_BELAKANG)!==kosong(u.KEP_BELAKANG); }              // belakang: dua-duanya kosong (1 kompartemen) atau dua-duanya isi
function unitFind(np){ var k=String(np||'').toUpperCase().replace(/\s+/g,''); return (F.units||[]).filter(function(u){return String(u.NOPOL).toUpperCase().replace(/\s+/g,'')===k;})[0]; }
function loadUnits(force){ if(F.units&&!force) return Promise.resolve(F.units); return (force?run:runC)('apiUnitList',S.token).then(function(u){F.units=u; return u;}); }
function grKey(tgl,po,qty){ return String(tgl||'').slice(0,10)+'|'+String(po||'').trim()+'|'+Math.round(Math.abs(Number(qty)||0)); }
function grIndex(list){ var m={}; (list||[]).slice().sort(function(a,b){return String(a.md).localeCompare(String(b.md));}).forEach(function(g){
    var k=grKey(g.tanggal,g.no_po,g.qty); if(!m[k]) m[k]={aktif:[],hist:[]};
    if(Number(g.qty)<0){ var awal=m[k].aktif.shift(); if(awal) m[k].hist.push([awal,g]); else m[k].hist.push([null,g]); }
    else m[k].aktif.push(g); }); return m; }
function rpTxt(v){ var n=Math.round(Number(v)||0); return 'Rp. '+(n<0?'-':'')+n0(Math.abs(n)); }
function grModal(r,info){
  var tbl=function(rows){ return '<table class="dense"><thead><tr><th>No Material Document</th><th>Tanggal GR</th><th>Storage</th><th class="r">Qty</th><th class="r">Amount in LC</th><th>Status</th></tr></thead><tbody>'+
    rows.map(function(x){ return '<tr><td class="mono"><b>'+esc(x[0].md)+'</b></td><td>'+fdate(x[0].tanggal)+'</td><td>'+esc(x[0].storage||'-')+'</td><td class="r num">'+n0(x[0].qty)+'</td><td class="r num">'+rpTxt(x[0].amount)+'</td><td>'+x[1]+'</td></tr>'; }).join('')+'</tbody></table>'; };
  var h=info&&info.aktif.length?tbl([[info.aktif[0],'GR']]):'<div class="empty">Belum GR</div>';
  if(info&&info.hist.length){ var hr=[]; info.hist.forEach(function(pr){ if(pr[0]) hr.push([pr[0],'GR awal']); hr.push([pr[1],'Cancel']); });
    h+='<h3 style="margin:14px 0 8px">History cancel</h3>'+tbl(hr); }
  modal('Validasi GR SAP','<div class="tbl-wrap">'+h+'</div>','<button class="btn ghost" data-close>Tutup</button>'); }
function sapErrHtml(label,err){ return err?'<div class="note" style="background:#fef2f2;border:1px solid #fecaca;color:#991b1b;border-radius:10px;padding:10px 12px;margin-bottom:10px"><b>'+esc(label)+':</b> '+esc(err)+' — kolom Validasi belum bisa dipercaya, muat ulang halaman.</div>':''; }
function pgRecv(){
  if(FCfieldRecv()&&FCterimaUrl()){ FCpgRecvField(); return; }   // pintu lama ?terima=1 tetap ringkas; web utama penerima dapat daftar lengkap
  var field=FCfieldRecv();
  var r0=F.recvRng||[fuMonth()+'-01',fuToday()];
  $('#page').innerHTML=(typeof FCrcvTabs==='function'?FCrcvTabs('fu-recv'):'')+pageH(field?'PENERIMAAN SOLAR':'Penerimaan','',(field?FCrcvBtn4Html():'<button class="btn-add" id="rvAdd"><i>+</i>Form Penerimaan</button>'))+
    uiFilter({aria:'Filter penerimaan',cls:'rp-fb',fields:[uiFld('Dari','<input type="date" id="rvA" value="'+r0[0]+'">'),uiFld('Sampai','<input type="date" id="rvB" value="'+r0[1]+'">'),uiFld('Shift','<select id="rvShift"><option value="">All Shift</option><option value="1">Shift 1</option><option value="2">Shift 2</option></select>'),
      uiFld('Jalur','<select id="rvFjl"></select>'),uiFld('Transportir','<select id="rvFtr"></select>'),uiFld('Tandon','<select id="rvFst"></select>'),uiFld('PO','<select id="rvFpo"></select>'),
      '<label class="rd-fld q-fld"><span>Cari</span><input id="rvQ" class="q" placeholder="Transportir / driver / nopol / lambung / dokumen / PO…"></label>'],meta:'Rentang '+sdate(r0[0])+' – '+sdate(r0[1])})+
    (typeof FCdraftSatuCard==='function'?FCdraftSatuCard():FCdraftCard())+'<div class="kpis k4" id="rvKpi"></div>'+(field?'<div id="rvFlow"></div>':'')+
    '<div class="card tc'+tcCls('rv')+'">'+tcHead('Daftar penerimaan','',((recvStaff()||field)?'<button type="button" class="btn ghost sm xp" id="rvXlsData" title="Export data penerimaan asli, semua kolom">⬇ Export Data</button><button type="button" class="btn ghost sm" id="rvSap" title="Satu baris per DO, kolom siap tempel di GR (101) SAP">⬇ Export GR</button>':'')+tcBtn('rv'),'rvN')+'<div class="tbl-wrap" id="rvTbl"><div class="empty">Memuat…</div></div></div>';
  $('#rvQ').value=F.recvQ||'';
  var ch=function(){var a=$('#rvA').value,b=$('#rvB').value||a; if(!a) return; if(b<a) b=a; F.recvRng=[a,b]; pgRecv();};
  $('#rvA').onchange=ch; $('#rvB').onchange=ch; $('#rvShift').value=F.recvShift||''; $('#rvShift').onchange=function(){ F.recvShift=this.value; if(F.recvDraw) F.recvDraw(); if(typeof FCflowEmbed==='function') FCflowEmbed(); };
  if(field&&typeof FCrcvBtn4Bind==='function') FCrcvBtn4Bind(); if(field&&typeof FCflowEmbed==='function') FCflowEmbed();
  if(!field) $('#rvAdd').onclick=function(){ recvForm({TANGGAL:fuToday(),SHIFT:1,VISUAL:'BERSIH'}); };
  if($('#rvSap')) $('#rvSap').onclick=recvSapXls; if($('#rvXlsData')) $('#rvXlsData').onclick=recvDataXls;
  var v=function(x,d){ return x===''||x==null?'<span class="mu">-</span>':String(+(+x).toFixed(d==null?2:d)).replace('.',','); };
  var draw=function(){
    var q=(F.recvQ||'').trim().toUpperCase(), fv=recvF();
    recvFSel(F.recvRows||[]);
    var sh=F.recvShift||''; var rows=(F.recvRows||[]).filter(function(r){return (!sh||String(r.SHIFT)===sh)&&(!q||[r.TRANSPORTIR,r.DRIVER,r.NO_LAMBUNG,r.NOPOL,r.NO_DOKUMEN,r.NO_PO,r.JALUR,r.STORAGE,r.KETERANGAN].join(' ').toUpperCase().indexOf(q)>=0)&&recvFHit(r,fv);});
    F.recvView=rows; var T={k:0,f:0,a:0,d:0,red:0}, V={}; rows.forEach(function(r){ var c=recvCalc(r), qf=r.QTY_FLOW!==''&&r.QTY_FLOW!=null?r.QTY_FLOW:c.qty; var vk=r.TRANSPORTIR||'-'; if(!V[vk])V[vk]={q:0,n:0,d:0}; V[vk].q+=Number(qf)||0; V[vk].n++; V[vk].d+=Number(r.DEV_ACT!==''&&r.DEV_ACT!=null?r.DEV_ACT:c.devAct)||0; });
    var grSeen={};
    (F.recvRows||rows).forEach(function(r){ var c=recvCalc(r), qf=r.QTY_FLOW!==''&&r.QTY_FLOW!=null?r.QTY_FLOW:c.qty;
      var gk=grKey(r.TANGGAL,r.NO_PO,qf), gi=(F.grIdx||{})[gk], gn=grSeen[gk]=(grSeen[gk]||0)+1;
      r._gr=gi&&gi.aktif[gn-1]?{aktif:[gi.aktif[gn-1]],hist:gi.hist}:(gi?{aktif:[],hist:gi.hist}:null); });   // alokasi GR dari seluruh rentang, filter tidak menggeser ✓/✕
    var totL=0; var h=rows.map(function(r,i){ var c=recvCalc(r), qf=r.QTY_FLOW!==''&&r.QTY_FLOW!=null?r.QTY_FLOW:c.qty, da=r.DEV_ACT!==''&&r.DEV_ACT!=null?r.DEV_ACT:c.devAct, dd=r.DEV_DO!==''&&r.DEV_DO!=null?r.DEV_DO:c.devDo,
        lp=r.LOST_PCT!==''&&r.LOST_PCT!=null?r.LOST_PCT:c.lost, dp=r.DEV_DO_PCT!==''&&r.DEV_DO_PCT!=null?r.DEV_DO_PCT:c.devDoP, vt=r.VOL_TERA!==''&&r.VOL_TERA!=null?r.VOL_TERA:c.vol;
      T.k+=Number(r.KAPASITAS)||0; T.f+=Number(qf)||0; T.a+=Number(da)||0; T.d+=Number(dd)||0;
      var qn=Number(qf)||0;   // same rule as Dashboard Penerimaan "Ritase > 0,30%" (merahActual): |dev. actual / qty flow| over 0,30%
      if(qn&&da!==''&&da!=null&&Math.abs(da/qn)>DEV_LIM) T.red++;
      var pc=function(x){ return x===''||x==null?'-':'<span class="'+(Math.abs(x)>FAME.dev?'neg':'')+'">'+fpct(x)+'</span>'; };
      return '<tr class="rv-row" data-rv="'+i+'" title="Klik untuk detail"><td class="c">'+(recvStaff()?'<button type="button" class="btn ghost sm" data-rv-edit="'+i+'">Edit</button>':'<span class="mu">-</span>')+'</td><td>'+fdate(r.TANGGAL)+'</td><td class="c">'+r.SHIFT+'</td><td>'+esc(r.TRANSPORTIR)+'</td><td>'+esc(r.DRIVER)+'</td><td class="mono">'+esc(r.NO_LAMBUNG)+'</td><td class="mono">'+esc(r.NOPOL)+'</td><td class="mono">'+esc(r.NO_DOKUMEN)+'</td><td class="mono">'+esc(r.NO_PO)+'</td>'+
        '<td class="r num">'+fn0(r.KAPASITAS)+'</td><td class="r num">'+v(r.T2_DEPAN,1)+' / '+v(r.T2_BELAKANG,1)+'</td><td class="r num">'+v(r.TERA_DEPAN,1)+' / '+v(r.TERA_BELAKANG,1)+'</td><td class="r num">'+v(r.SELISIH!==''?r.SELISIH:c.sel,1)+'</td>'+
        '<td class="c">'+esc(r.VISUAL||'-')+'</td><td class="r num">'+v(r.DENSITY,4)+'</td><td class="r num">'+v(r.TEMP,1)+'</td>'+
        '<td class="c">'+esc(r.JALUR||'-')+'</td><td class="c"><b>'+esc(r.STORAGE)+'</b></td><td class="c mono">'+esc(r.JAM_START||'-')+'–'+esc(r.JAM_STOP||'-')+'</td>'+
        '<td class="r num">'+flowTampil(r,r.START_FLOW)+'</td><td class="r num">'+flowTampil(r,r.END_FLOW)+'</td><td class="r num"><b>'+fn0(qf)+'</b></td><td class="r num">'+fn0(vt==null?'':Math.round(vt))+'</td>'+
        '<td class="r">'+fdev(da==null?'':Math.round(da))+'</td><td class="c">'+pc(lp)+'</td><td class="r">'+fdev(dd==null?'':dd)+'</td><td class="c">'+pc(dp)+'</td>'+
        '<td>'+aprChip(r)+'</td><td>'+esc(r.KETERANGAN)+'</td><td>'+esc(r.UPDATED_BY||r.CREATED_BY||'')+'</td>'+
        '<td class="c" data-gr="'+i+'" title="Validasi GR SAP" style="cursor:pointer;font-weight:700;color:'+(F.grErr?'#b45309':r._gr&&r._gr.aktif.length?'#15803d':'#b91c1c')+'">'+(F.grErr?'?':r._gr&&r._gr.aktif.length?'✓':'✕')+'</td></tr>';}).join('');
    $('#rvTbl').innerHTML=sapErrHtml('Validasi GR SAP gagal dimuat',F.grErr)+'<table class="dense"><thead><tr><th>Aksi</th><th>Tanggal</th><th>Shift</th><th>Transportir</th><th>Driver</th><th>No lambung</th><th>No polisi</th><th>No dokumen</th><th>No PO</th><th>Kapasitas</th><th>T2 D / B</th><th>Tera site D / B</th><th>Selisih (cm)</th><th>Visual</th><th>Density</th><th>Temp</th><th>Jalur</th><th>Tandon</th><th>Jam</th><th>Flow awal</th><th>Flow akhir</th><th>Qty flow</th><th>Vol. tera</th><th>Dev. actual</th><th>Lost %</th><th>Dev. DO</th><th>Dev. DO %</th><th>Approval GL</th><th>Keterangan</th><th>Input oleh</th><th>Validasi</th></tr></thead><tbody>'+
      (h||'<tr><td colspan="31" class="empty">Belum ada penerimaan</td></tr>')+'</tbody><tfoot><tr><td colspan="9">TOTAL ('+rows.length+' penerimaan)</td><td class="r num">'+n0(T.k)+'</td><td colspan="11"></td><td class="r num">'+n0(T.f)+'</td><td></td><td class="r">'+dev(Math.round(T.a))+'</td><td class="c">'+(T.f?fpct(T.a/T.f):'-')+'</td><td class="r">'+dev(T.d)+'</td><td class="c">'+(T.f?fpct(T.d/T.f):'-')+'</td><td colspan="4"></td></tr></tfoot></table>';
    tcOpt($('#rvTbl table'),[4,5,6,8,9,10,11,12,13,14,15,18,19,20,25,26,28,29]);   // Blend tidak ditampilkan di Daftar penerimaan (data & hitungan tetap)
    var avg=T.f?T.a/T.f:null;   // the table's total Lost %
    var vnd=['PPN','SADP','PPI']; Object.keys(V).forEach(function(k){ if(vnd.indexOf(k)<0)vnd.push(k); });
    $('#rvKpi').innerHTML=kpiU('Total diterima',n0(T.f)+' <small class="u">L</small> <small style="font-size:15px;color:'+(avg!=null&&Math.abs(avg)>DEV_LIM?'#b91c1c':'#15803d')+'">'+(avg==null?'-':fpct(avg))+'</small>','',dev(Math.round(T.a))+' L<br>'+vnd.map(function(k){return k+' '+((V[k]||{}).n||0);}).join(' · '))+
      vnd.slice(0,3).map(function(k){ var x=V[k]||{q:0,n:0,d:0}, pc=x.q?x.d/x.q:null;
        return kpiU(k,n0(x.q)+' <small class="u">L</small> <small style="font-size:15px;color:'+(pc!=null&&Math.abs(pc)>DEV_LIM?'#b91c1c':'#15803d')+'">'+(pc==null?'-':fpct(pc))+'</small>','',dev(Math.round(x.d))+' L · '+x.n+' penerimaan'); }).join('');
    $('#rvN').textContent=rows.length+' baris'+(q?' · hasil cari':'')+(recvFOn()?' · difilter':'');
    $('#rvTbl').querySelectorAll('tr[data-rv]').forEach(function(tr){tr.onclick=function(){recvDetail(F.recvView[+tr.dataset.rv]);};});
    $('#rvTbl').querySelectorAll('[data-rv-edit]').forEach(function(b){b.onclick=function(ev){ev.stopPropagation(); recvForm(F.recvView[+b.dataset.rvEdit]);};});
    $('#rvTbl').querySelectorAll('td[data-gr]').forEach(function(td){td.onclick=function(ev){ev.stopPropagation(); var r=F.recvView[+td.dataset.gr]; grModal(r,r&&r._gr);};});
  };
  F.recvDraw=draw;
  $('#rvQ').oninput=function(){F.recvQ=this.value; draw();};
  RECV_F.forEach(function(x){ $('#'+x[0]).onchange=function(){ recvF()[x[1]]=this.value; draw(); }; });
  FCdraftLoad(); if(typeof FCnpDraftLoad==='function') FCnpDraftLoad();
  var load=function(force){ return Promise.all([runC('apiFuelList',S.token,'PENERIMAAN',r0[0],r0[1]),loadUnits(force).catch(function(){return [];}),runC('apiGrSapList',S.token,r0[0],r0[1]).catch(function(e){return {rows:[],_err:(e&&e.message)||String(e)};})]).then(function(x){ var rows=x[0]; F.grErr=(x[2]&&x[2]._err)||''; F.grIdx=grIndex((x[2]&&x[2].rows)||[]);
    rows.sort(function(a,b){return String(b.TANGGAL).localeCompare(String(a.TANGGAL))||b.SHIFT-a.SHIFT||String(b.JAM_START).localeCompare(String(a.JAM_START));}); F.recvRows=rows; draw(); }); };
  F.recvRefresh=function(){ rcClear(); FCdraftLoad(); if(typeof FCnpDraftLoad==='function') FCnpDraftLoad();
    return load(true); };   // tombol Refresh global di header: daftar/KPI/vendor/Validasi GR/draft/unit dimuat ulang, filter aktif tetap
  load().catch(fail);
}
/* ---- filter daftar penerimaan: jalur, transportir, tandon, PO (pilihan dari data rentang yang dimuat) ---- */
var RECV_F=[['rvFjl','JALUR'],['rvFtr','TRANSPORTIR'],['rvFst','STORAGE'],['rvFpo','NO_PO']];
function recvF(){ if(!F.recvF) F.recvF={JALUR:'',TRANSPORTIR:'',STORAGE:'',NO_PO:''}; return F.recvF; }
function recvFKey(v){ return String(v==null?'':v).replace(/\s+/g,' ').trim().toUpperCase(); }
function recvFHit(r,fv){ return Object.keys(fv).every(function(k){ return !fv[k]||recvFKey(r[k])===fv[k]; }); }
function recvFOn(){ var fv=recvF(); return Object.keys(fv).some(function(k){ return fv[k]; }); }
function recvFSel(rows){
  var fv=recvF();
  RECV_F.forEach(function(x){ var el=$('#'+x[0]); if(!el) return; var seen={};
    rows.forEach(function(r){ var k=recvFKey(r[x[1]]); if(k) seen[k]=1; });
    if(fv[x[1]]) seen[fv[x[1]]]=1;
    var L=Object.keys(seen).sort(function(a,b){ var na=/(\d+)/.exec(a),nb=/(\d+)/.exec(b); return x[1]==='JALUR'&&na&&nb&&+na[1]!==+nb[1]?+na[1]-+nb[1]:a<b?-1:a>b?1:0; });
    el.innerHTML='<option value="">Semua</option>'+opt(L,fv[x[1]]); });
}
/* ---- ADMIN: rekap penerimaan format SAP (GR 101) untuk ditempel di SAP. Server menyusun kolom (GET /api/reports/penerimaan-sap);
   baris mengikuti rentang tanggal halaman Penerimaan dan hasil cari yang tampil. */
function recvDetail(r){
  if(!r) return; var c=recvCalc(r), qf=r.QTY_FLOW!==''&&r.QTY_FLOW!=null?r.QTY_FLOW:c.qty, da=r.DEV_ACT!==''&&r.DEV_ACT!=null?r.DEV_ACT:c.devAct;
  var kv=[['Tanggal',fdate(r.TANGGAL)+' · Shift '+esc(r.SHIFT)],['Transportir',esc(r.TRANSPORTIR||'-')],['No dokumen',esc(r.NO_DOKUMEN||'-')],['No PO',esc(r.NO_PO||'-')],['Jalur → tandon',esc(r.JALUR||'-')+' → '+esc(r.STORAGE||'-')],['Qty flow',fn0(qf)+' L'],['Dev. actual (tera − flow)',(da==null||da===''?'-':dev(Math.round(da))+' L')],['Dev. DO (flow − DO)',r.DEV_DO!==''&&r.DEV_DO!=null?dev(Math.round(r.DEV_DO))+' L':'-'],['Tera vs DO (tera − DO)',r.DEV_TERA_DO!==''&&r.DEV_TERA_DO!=null?dev(Math.round(r.DEV_TERA_DO))+' L':'-'],['Approval GL',esc(r.APPROVAL_GL||'-')+(aprStatus(r)?' · '+esc(aprStatus(r)):'')],['Foto bukti',Number(r.FOTO_COUNT||0)+'/3'+(recvStaff()?'<div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">'+[[1,'Foto Flow'],[2,'Foto Sample Solar'],[3,'Foto Actual BA']].map(function(x){return '<button type="button" data-rvd-foto="'+x[0]+'" title="Klik '+x[1]+' untuk lihat besar / edit" style="border:1px solid var(--border);border-radius:10px;padding:6px;background:var(--surface);cursor:pointer;text-align:left"><span id="rvdFoto'+x[0]+'" style="display:flex;width:92px;height:64px;align-items:center;justify-content:center;color:var(--muted);font-size:11px">Memuat…</span><small style="display:block;margin-top:5px">'+x[1]+'</small></button>';}).join('')+'</div>':' (Flow, Sample Solar, Actual BA)')],['Keterangan',esc(r.KETERANGAN||'-')],['Input oleh',esc(r.UPDATED_BY||r.CREATED_BY||'-')]];
  modal('Detail penerimaan','<table class="kv-t">'+kv.map(function(x){return '<tr><td>'+x[0]+'</td><td>'+x[1]+'</td></tr>';}).join('')+'</table>',
    recvStaff()?'<button class="btn ghost" id="rvdB">Bukti / Print BA</button><button class="btn ghost" id="rvdF">Foto</button><span class="sp"></span><button class="btn ghost" id="rvdD">Hapus</button><button class="btn" id="rvdE">Edit</button>':'<button class="btn ghost" data-close>Tutup</button>');
  if(!recvStaff()) return;
  $('#rvdB').onclick=function(){ recvBukti(r); };
  $('#rvdF').onclick=function(){ closeModal(); FCfotoEdit(r); };
  document.querySelectorAll('[data-rvd-foto]').forEach(function(b){ b.onclick=function(){ closeModal(); FCfotoEdit(r,Number(b.dataset.rvdFoto)); }; });
  [1,2,3].forEach(function(slot){ FCfotoAmbil(FCfotoUrlPenerimaan(r.ID,slot)).then(function(src){
    var box=document.getElementById('rvdFoto'+slot); if(!box){ if(src) URL.revokeObjectURL(src); return; }
    box.innerHTML=src?'<img src="'+src+'" alt="" style="width:92px;height:64px;object-fit:cover;border-radius:6px">':'Belum ada foto';
  }).catch(function(){ var box=document.getElementById('rvdFoto'+slot); if(box) box.textContent='Gagal dimuat'; }); });
  $('#rvdE').onclick=function(){ closeModal(); recvForm(r); };
  $('#rvdD').onclick=function(){ closeModal(); delBtn('PENERIMAAN',r.ID,pgRecv)(); };
}
function aprStatus(r){ return r.APPROVAL_GL?(r.APPROVAL_STATUS||'MENUNGGU'):''; }
function aprChip(r){ var st=aprStatus(r); if(!st) return '<span class="mu">-</span>';
  return '<span class="chip '+(st==='APPROVED'?'ok':st==='DITOLAK'?'bad':'warn')+'" title="'+esc(r.CATATAN_APPROVAL||'')+'">'+esc(r.APPROVAL_GL)+' · '+esc(st)+'</span>'; }
function recvStaff(){ return !!S.user&&S.mode!=='TRANSFER'&&(['ADMIN','SCM','GL'].indexOf(S.user.role)>=0||tgFieldReceiver()); }
function recvSapXls(){
  var rg=F.recvRng||[fuMonth()+'-01',fuToday()], view=F.recvView||[], keep={}, q=(F.recvQ||'').trim()||(recvFOn()?'filter':'');
  view.forEach(function(r){ keep[r.ID]=1; });
  loading(true,'Menyiapkan rekap SAP…');
  run('apiRecvSap',S.token,rg[0],rg[1]).then(function(r){
    var head=r.rows[0], body=r.rows.slice(1).filter(function(_,i){ return !q||keep[r.ids[i]]; });
    if(!body.length){ loading(false); toast('Tidak ada penerimaan di rentang ini.',4000); return; }
    var aoa=[head].concat(body), ws=XLSX.utils.aoa_to_sheet(aoa), w=[];
    aoa.forEach(function(row){ row.forEach(function(v,i){ var l=String(v==null?'':v).length; w[i]=Math.min(30,Math.max(w[i]||6,l+2)); }); });
    ws['!cols']=w.map(function(x){return {wch:x};});
    var wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,ws,'GR SAP');
    var nm=r.nama+(q?' (hasil cari-filter)':'');
    XLSX.writeFile(wb,nm+'.xlsx'); loading(false); toast('Rekap SAP: '+body.length+' penerimaan · '+nm+'.xlsx',5000);
  }).catch(fail);
}
/* Export Data: data penerimaan asli semua kolom, laporan siap pakai berwarna.
   Baris mengikuti filter/cari yang tampil di Daftar penerimaan. */
function recvDataAoa(rows,rg){
  var head=['Tanggal','Shift','Transportir','Driver','No lambung','No polisi','No dokumen','No PO','Kapasitas (DO)','T2 depan','T2 belakang','Tera site depan','Tera site belakang','Selisih (cm)','Visual','Density','Temp','Blend','Jalur','Tandon','Jam start','Jam stop','Flow awal','Flow akhir','Qty flow','Vol. tera','Dev. actual','Lost %','Dev. DO','Dev. DO %','Approval GL','Status approval','Catatan approval','Keterangan','Input oleh','Diedit oleh','Validasi GR'];
  var aoa=[['Penerimaan \u00b7 '+fdate(rg[0])+' \u2013 '+fdate(rg[1])],[],head];
  var n=function(v){ var x=num(v); return x===''?'' :x; };
  var T={k:0,f:0,vt:0,da:0,dd:0};
  (rows||[]).forEach(function(r){ var c=recvCalc(r);
    var pick=function(a,b){ return a!==''&&a!=null?a:b; };
    var qf=pick(r.QTY_FLOW,c.qty), vt=pick(r.VOL_TERA,c.vol), da=pick(r.DEV_ACT,c.devAct), dd=pick(r.DEV_DO,c.devDo),
        lp=pick(r.LOST_PCT,c.lost), dp=pick(r.DEV_DO_PCT,c.devDoP), sel=pick(r.SELISIH,c.sel);
    T.k+=Number(r.KAPASITAS)||0; T.f+=Number(qf)||0; T.vt+=Number(vt)||0; T.da+=Number(da)||0; T.dd+=Number(dd)||0;
    aoa.push([fdate(r.TANGGAL),Number(r.SHIFT)||r.SHIFT||'',r.TRANSPORTIR||'',r.DRIVER||'',r.NO_LAMBUNG||'',r.NOPOL||'',r.NO_DOKUMEN||'',r.NO_PO||'',
      n(r.KAPASITAS),n(r.T2_DEPAN),n(r.T2_BELAKANG),n(r.TERA_DEPAN),n(r.TERA_BELAKANG),sel==null?'':Number(sel),r.VISUAL||'',n(r.DENSITY),n(r.TEMP),bTxt(c).t,
      r.JALUR||'',r.STORAGE||'',r.JAM_START||'',r.JAM_STOP||'',(String(r.STORAGE||'').trim().toUpperCase()==='FS10'?'':n(r.START_FLOW)),(String(r.STORAGE||'').trim().toUpperCase()==='FS10'?'':n(r.END_FLOW)),
      qf==null?'':Number(qf),vt==null?'':Math.round(vt),da==null?'':Math.round(da),lp==null?'':Number(lp),dd==null?'':Number(dd),dp==null?'':Number(dp),
      r.APPROVAL_GL||'',aprStatus(r),r.CATATAN_APPROVAL||'',r.KETERANGAN||'',r.CREATED_BY||'',r.UPDATED_BY||'',
      F.grErr?'?':r._gr&&r._gr.aktif.length?'\u2713':'\u2715']);
  });
  if(rows&&rows.length){ var tot=new Array(head.length).fill(''); tot[0]='TOTAL';
    tot[8]=T.k; tot[24]=T.f; tot[25]=Math.round(T.vt); tot[26]=Math.round(T.da); tot[27]=T.f?T.da/T.f:''; tot[28]=T.dd; tot[29]=T.f?T.dd/T.f:'';
    aoa.push(tot); }
  return aoa;
}
function recvDataXls(){
  var rows=F.recvView||[], rg=F.recvRng||[fuMonth()+'-01',fuToday()];
  if(!rows.length){ toast('Belum ada penerimaan untuk di-export'); return; }
  var aoa=recvDataAoa(rows,rg);
  var cols=aoa[2].map(function(h,ci){ var m=String(h).length+2;
    aoa.slice(3).forEach(function(row){ var v=row[ci]; if(v===''||v==null) return;
      var len=typeof v==='number'?(ci===27||ci===29?8:String(Math.round(Math.abs(v))).length+Math.floor((String(Math.round(Math.abs(v))).length-1)/3)+3):String(v).length+2;
      m=Math.max(m,len); });
    return Math.min(32,m); });
  var nm='Penerimaan_'+rg[0]+'_sd_'+rg[1]+'.xlsx';
  fcXlsxDownload([{name:'Penerimaan',aoa:aoa,cols:cols,opts:{totalCol:0,ctr:[1,14,17,18,19,20,21,36],dec:[9,10,11,12,13,16],dec4:[15],pct:[27,29]}}],nm);
  toast('Export '+nm+': '+rows.length+' penerimaan',5000);
}
/* ---- ADMIN: bukti penerimaan / berita acara penerimaan BBM per DO, A4 portrait dengan kop BA.
   Nomor cetak dari penghitung cetak BA (apiBaNomor), kunci per penerimaan. */
function recvBukti(r){
  var w=window.open('','_blank'); if(!w){ toast('Pop-up diblokir browser. Izinkan pop-up untuk situs ini.',6000); return; }
  w.document.write('<p style="font-family:Arial;padding:40px;color:#555">Menyiapkan bukti penerimaan…</p>');
  var fotoLabels=['Foto Flow','Foto Sample Solar','Foto Actual BA'];
  var ambilFoto=function(sl){ return fetch('/api/fuel/PENERIMAAN/'+r.ID+'/foto/'+sl,{headers:{authorization:'Bearer '+S.token}})
    .then(function(rr){ return rr.ok?rr.blob():null; })
    .then(function(b){ if(!b) return null; return new Promise(function(res){ var fr=new FileReader(); fr.onload=function(){res({label:fotoLabels[sl-1],src:fr.result});}; fr.onerror=function(){res(null);}; fr.readAsDataURL(b); }); })
    .catch(function(){ return null; }); };
  var qrList=[];
  if(r.CREATED_BY) qrList.push({kunci:'RECV|'+r.ID+'|fuelman',no:r.NO_DOKUMEN||'',perihal:'Berita Acara Penerimaan BBM',nama:r.CREATED_BY,jabatan:'Fuelman',waktu:r.TANGGAL});
  if(r.APPROVAL_STATUS==='APPROVED'&&r.APPROVAL_GL) qrList.push({kunci:'RECV|'+r.ID+'|gl',no:r.NO_DOKUMEN||'',perihal:'Berita Acara Penerimaan BBM',nama:r.APPROVAL_GL,jabatan:'GL Fuel',waktu:r.APPROVAL_AT||r.TANGGAL});
  Promise.all([run('apiBaNomor',S.token,'BUKTI-PENERIMAAN|'+r.ID,r.TANGGAL,r.TANGGAL),ambilFoto(1),ambilFoto(2),ambilFoto(3),ttdQrs(qrList,68)]).then(function(x){
    w.document.open(); w.document.write(recvBuktiHtml(r,x[0].n,x.slice(1,4).filter(Boolean),x[4])); w.document.close();
    baPrintWin(w);
  }).catch(function(e){ w.close(); fail(e); });
}
function recvBuktiHtml(r,n,photos,qr){ qr=qr||{}; var bw=baWordingCustom('penerimaan',{hari:BA_HARI[new Date(String(r.TANGGAL)+'T00:00:00').getDay()],tanggal:baTgl(new Date(String(r.TANGGAL)+'T00:00:00')),shift:r.SHIFT});
  var c=recvCalc(r), B=bTxt(c), tg=new Date(String(r.TANGGAL)+'T00:00:00'), now=new Date();
  var pick=function(a,b){ return a!==''&&a!=null?a:b; };
  var qf=pick(r.QTY_FLOW,c.qty), vt=pick(r.VOL_TERA,c.vol), da=pick(r.DEV_ACT,c.devAct), dd=pick(r.DEV_DO,c.devDo), lp=pick(r.LOST_PCT,c.lost), dp=pick(r.DEV_DO_PCT,c.devDoP);
  var D=function(x,d){ return x===''||x==null?'-':String(+(+x).toFixed(d==null?2:d)).replace('.',','); };
  var L=function(v){ return v===''||v==null?'-':n0(v)+' L'; };   // data penerimaan sudah liter penuh, jangan lewat lapFmt (KL x1000)
  var P=function(v){ return v===''||v==null?'':' ('+fpct(v)+')'; };
  var rows=[['Transportir',esc(r.TRANSPORTIR||'-')],['Driver',esc(r.DRIVER||'-')],['No polisi / lambung',esc(r.NOPOL||'-')+' / '+esc(r.NO_LAMBUNG||'-')],
    ['No dokumen (DO)',esc(r.NO_DOKUMEN||'-')],['No PO',esc(r.NO_PO||'-')],['Qty DO',L(r.KAPASITAS)],
    ['Tera T2 depan / belakang',D(r.T2_DEPAN,1)+' / '+D(r.T2_BELAKANG,1)+' cm'],['Tera site depan / belakang',D(r.TERA_DEPAN,1)+' / '+D(r.TERA_BELAKANG,1)+' cm'],
    ['Visual',esc(r.VISUAL||'-')],['Density / temp',D(r.DENSITY,4)+' / '+D(r.TEMP,1)+' °C'+(B.t!=='-'?' · '+esc(B.t):'')],
    ['Jalur → tandon',esc(r.JALUR||'-')+' → '+esc(r.STORAGE||'-')],['Jam bongkar',esc(r.JAM_START||'-')+' – '+esc(r.JAM_STOP||'-')],
    ['Flowmeter awal / akhir',fs10Row(r)?'- / -':fn0(r.START_FLOW)+' / '+fn0(r.END_FLOW)],['<b>Qty diterima (flowmeter)</b>','<b>'+L(qf)+'</b>'],
    ['Volume tera',L(vt==null||vt===''?'':Math.round(vt))],['Deviasi actual',L(da==null||da===''?'':Math.round(da))+P(lp)],['Deviasi DO',L(dd)+P(dp)],
    ['Approval GL',esc(r.APPROVAL_GL||'-')+(aprStatus(r)?' · '+esc(aprStatus(r)):'')+(r.CATATAN_APPROVAL?' · '+esc(r.CATATAN_APPROVAL):'')],['Keterangan',esc(r.KETERANGAN||'-')]];
  var tbl='<table class="kv">'+rows.map(function(x){ return '<tr><td>'+x[0]+'</td><td>'+x[1]+'</td></tr>'; }).join('')+'</table>';
  var body='<h1>'+esc(bw&&bw.judul?bw.judul:'BERITA ACARA PENERIMAAN BBM')+'</h1><h2>NO DOKUMEN: '+esc(r.NO_DOKUMEN||'-')+'</h2>'+(bw&&bw.perihal?'<p style="text-align:center;font-weight:bold">Perihal: '+esc(bw.perihal)+'</p>':'')+
    '<p class="in">'+esc(bw&&bw.intro?bw.intro:'Pada hari '+BA_HARI[tg.getDay()]+', tanggal '+baTgl(tg)+', shift '+r.SHIFT+', telah dilakukan penerimaan BBM solar dengan rincian sebagai berikut:')+'</p>'+tbl+
    '<p>'+esc(bw&&bw.penutup?bw.penutup:'Demikian berita acara penerimaan ini dibuat dengan sebenarnya untuk dipergunakan sebagaimana mestinya.')+'</p>'+
    '<div class="dt-r">Tanah Bumbu, '+baTgl(tg)+'</div>'+
    '<table class="sg"><tr><td>Diserahkan Oleh,</td><td>Diterima Oleh,</td><td>Disaksikan Oleh,</td><td>Diketahui Oleh,</td></tr><tr><td class="sp"></td><td class="sp">'+(qr['RECV|'+r.ID+'|fuelman']||'')+'</td><td class="sp"></td><td class="sp">'+(qr['RECV|'+r.ID+'|gl']||'')+'</td></tr>'+
    '<tr><td><div class="nm">'+esc(r.DRIVER||'')+'</div></td><td><div class="nm">'+esc(r.CREATED_BY||'')+'</div></td><td><div class="nm"></div></td><td><div class="nm">'+esc(r.APPROVAL_GL||'')+'</div></td></tr>'+
    '<tr><td>'+esc(bw?bw.job(0,'Driver '+(r.TRANSPORTIR||'')):'Driver '+(r.TRANSPORTIR||''))+'</td><td>'+esc(bw?bw.job(1,'Fuelman'):'Fuelman')+'</td><td>'+esc(bw?bw.job(2,'Security'):'Security')+'</td><td>'+esc(bw?bw.job(3,'Group Leader'):'Group Leader')+'</td></tr></table>';
  return '<!doctype html><html><head><meta charset="utf-8"><title>BA Penerimaan '+esc(String(r.NO_DOKUMEN||'').replace(/\//g,'-'))+'</title><style>'+
    '@page{size:A4 portrait;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0}body{font-family:Calibri,Carlito,"Segoe UI",Arial,sans-serif;font-size:11pt;color:#111;-webkit-print-color-adjust:exact;print-color-adjust:exact}'+
    '.pg{position:relative;width:210mm;height:296.5mm;overflow:hidden;background:#fff}'+
    '.hd{position:absolute;top:0;left:0;width:210mm;height:37mm;overflow:hidden}.hd img{width:210mm;height:37mm;object-fit:contain;object-position:top center;display:block}'+
    '.ft{position:absolute;bottom:0;left:0;width:210mm;height:31mm;overflow:hidden}.ft img{position:absolute;bottom:0;left:0;width:210mm;height:31mm;object-fit:contain;object-position:bottom center;display:block}'+
    '.bd{position:absolute;top:40mm;left:18mm;right:18mm;bottom:37mm}.nt{position:absolute;bottom:32mm;left:18mm;right:18mm;z-index:3;font-size:7pt;color:#777;display:flex;justify-content:space-between}'+
    'h1{font-size:12pt;text-align:center;margin:0 auto;padding-bottom:3px;border-bottom:1.5px solid #111;display:table}h2{font-size:11pt;text-align:center;margin:6px 0 10px}'+
    'p{line-height:1.4;text-align:justify;margin:6px 0}p.in{text-indent:10mm}'+
    'table.kv{width:100%;border-collapse:collapse;font-size:9.2pt;margin:3px 0 5px}table.kv td{border:1px solid #333;padding:0.8mm 1.8mm;vertical-align:middle;line-height:1.22}table.kv td:first-child{width:52mm;background:#E8ECF1;font-weight:bold;white-space:nowrap}'+
    '.sg{width:100%;border-collapse:collapse}.sg td{text-align:center;width:25%;vertical-align:top;padding:1px 0}.sg .sp{height:14mm}.sg .nm{border-bottom:1px solid #111;margin:0 4mm;padding-bottom:1px;font-weight:bold;min-height:5mm}'+
    '.dt-r{text-align:right;margin:5px 0 2px}@media screen{body{background:#7d8590;padding:16px 0}.pg{margin:0 auto 16px;box-shadow:0 2px 12px rgba(0,0,0,.35)}}'+
    '.pg{page-break-after:always}.pg:last-child{page-break-after:auto}.lamp-img{display:block;max-width:100%;max-height:62mm;margin:3mm auto 6mm;object-fit:contain}.lamp-lb{text-align:center;font-weight:bold}'+
    '</style></head><body><div class="pg"><div class="hd"><img src="'+BA_LH.h+'"></div><div class="bd">'+body+'</div>'+
    '<div class="nt"><span>PRINT-'+('00'+n).slice(-3)+' · '+esc(r.TANGGAL)+' shift '+esc(r.SHIFT)+'</span><span>dicetak '+baTgl(now)+' '+p2(now.getHours())+':'+p2(now.getMinutes())+' · '+esc(S.user&&S.user.name||'')+'</span></div>'+
    '<div class="ft"><img src="'+BA_LH.f+'"></div></div>'+
    (function(){ if(!photos||!photos.length) return ''; var out='';
      for(var li=0;li<photos.length;li+=2){ out+='<div class="pg"><div class="hd"><img src="'+BA_LH.h+'"></div><div class="bd"><h1>LAMPIRAN'+(li?' (lanjutan)':'')+'</h1>'+
        photos.slice(li,li+2).map(function(ph){return '<div class="lamp-lb">'+esc(ph.label)+'</div><img class="lamp-img" src="'+ph.src+'">';}).join('')+'</div><div class="ft"><img src="'+BA_LH.f+'"></div></div>'; }
      return out; })()+
    '</body></html>';
}
/* ---- BAST PO KAPAL: laporan penerimaan solar per PO + periode, layout contoh BAST kapal,
   background kop/footer BA yang sudah ada (BA_LH), isinya saja yang diisi dari data penerimaan + Master PO. ---- */
var BAST_SUPPLIER={PPN:'PT. PERTAMINA PATRA NIAGA',SADP:'PT. SINARALAM DUTAPERDANA II',PPI:'PT. PETRO PERKASA INDONESIA',BIB:'PT. BORNEO INDO BARA'};
/* BAST PO KAPAL tinggal di list Berita Acara: pilih periode + PO, cetak */
function bastVendor(noPo){
  var m=((F.init&&F.init.po)||[]).filter(function(x){ return String(x[0])===String(noPo); })[0]||[];
  var kode=poSupplierCode(m[1],m[2]);
  return {kode:kode,full:BAST_SUPPLIER[kode]||'',text:String(m[2]||'')};
}
function pgBast(){
  var el=$('#page'); el.onclick=null;
  el.innerHTML=pageH('BAST PO Kapal','',baSelHtml())+'<div class="card"><div class="empty">Memuat…</div></div>';
  baSelBind();
  Promise.all([fuInit(),runC('apiBast',S.token)]).then(function(res){
    if(S.page!=='tp-bast') return;
    var list=res[1]||[];
    F.bastList=list;
    var rows=list.map(function(x){
      var v=bastVendor(x.noPo);
      return '<tr><td class="nowrap">'+fdate(x.dibuat||x.dari)+'</td>'+
      '<td class="nowrap">'+fdate(x.dari)+' – '+fdate(x.sampai)+'</td>'+
      '<td class="num"><b>'+esc(x.noPo)+'</b></td><td>'+esc(x.kapal||'-')+'</td>'+
      '<td>'+esc(v.full||v.kode||'supplier belum diisi di Master PO')+(v.text?' · '+esc(v.text):'')+'</td>'+
      '<td>'+(x.feedback?chip('Selesai','ok'):chip('Tunggu TTD','warn'))+'</td>'+
      '<td class="nowrap"><button type="button" class="btn ghost sm" data-bast="edit" data-id="'+esc(x.id)+'">Edit isi</button> '+
      '<button type="button" class="btn ghost sm" data-bast="print" data-id="'+esc(x.id)+'">Print</button> '+
      '<label class="btn ghost sm bast-up">'+(x.feedback?'Ganti file':'Upload BAST TTD')+'<input type="file" class="hidden" data-bast-file="'+esc(x.id)+'" accept=".pdf,image/*"></label> '+
      (x.feedback?'<button type="button" class="btn ghost sm" data-bast="open" data-id="'+esc(x.id)+'">Lihat file</button> ':'')+
      '<button type="button" class="btn ghost sm danger" data-bast="del" data-id="'+esc(x.id)+'">Hapus</button></td></tr>';
    }).join('');
    el.innerHTML=pageH('BAST PO Kapal','',baSelHtml()+baWordingBtn('bast')+'<button type="button" class="btn" id="bpNew">+ BAST baru</button>')+
      '<div class="card tc"><h3><span>Historical BA</span></h3><div class="tbl-wrap"><table class="dense">'+
      '<thead><tr><th>Dibuat</th><th>Periode</th><th>No. PO</th><th>Kapal</th><th>Vendor</th><th>Status</th><th>Aksi</th></tr></thead>'+
      '<tbody>'+(rows||'<tr><td colspan="7" class="empty">Belum ada BAST. Klik + BAST baru.</td></tr>')+'</tbody></table></div></div>';
    baSelBind();
    $('#bpNew').onclick=function(){ bastForm(null); };
    el.querySelectorAll('[data-bast]').forEach(function(b){ b.onclick=function(){
      var x=list.filter(function(y){ return y.id===b.dataset.id; })[0]; if(!x) return;
      if(b.dataset.bast==='edit') bastForm(x);
      else if(b.dataset.bast==='print') bastPrint(x);
      else if(b.dataset.bast==='open') bastOpenFeedback(x);
      else if(b.dataset.bast==='del') confirmBox('Hapus BAST','Hapus BAST PO '+x.noPo+' periode '+fdate(x.dari)+' – '+fdate(x.sampai)+'? File yang sudah diupload ikut terhapus.',function(){
        run('apiBastHapus',S.token,x.id).then(function(){ toast('BAST dihapus'); pgBast(); }).catch(fail);
      });
    }; });
    el.querySelectorAll('[data-bast-file]').forEach(function(inp){ inp.onchange=function(){
      var x=list.filter(function(y){ return y.id===inp.dataset.bastFile; })[0]; if(x&&this.files[0]) bastUpload(x,this.files[0],pgBast);
    }; });
  }).catch(fail);
}
/** Kirim file BAST bertanda tangan. x = catatan BAST; yang belum tercatat dibuat server sekalian. */
function bastUpload(x,f,after){
  if(!/^(application\/pdf|image\/(jpeg|png|webp))$/.test(f.type)){ toast('File harus PDF atau foto (JPG, PNG)',5000); return; }
  if(f.size>6*1024*1024){ toast('File BAST maksimal 6 MB',5000); return; }
  var rd=new FileReader();
  rd.onload=function(){ loading(true,'Mengupload BAST…');
    fetch('/api/presisi/bast/file',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+S.token},body:JSON.stringify({item:x,file:{name:f.name,data:String(rd.result)}})})
      .then(function(r){ return r.json().catch(function(){return {};}).then(function(j){ if(!r.ok) throw new Error(j.error||(r.status===413?'File terlalu besar untuk server':'HTTP '+r.status)); return j; }); })
      .then(function(l){ loading(false); F.bastList=l; rcClear(); toast('BAST PO '+x.noPo+' terupload'); after(); }).catch(fail); };
  rd.onerror=function(){ toast('File tidak bisa dibaca'); };
  rd.readAsDataURL(f);
}
/** x = BAST yang diedit; o = dari Monitoring PO: {noPo,recv,dari,sampai,after}. recv = penerimaan yang dicentang, periodenya terkunci */
function bastForm(x,o){
  o=o||{};
  var po=(F.init&&F.init.po)||[];
  if(!po.length){ toast('Master PO masih kosong. Upload Master PO dulu di Upload data.',5000); return; }
  var sig=lsGet('bastSig')||{}, sup=sig.sup||{}, supNm=function(n){ return sup[bastVendor(n).kode]||''; };   // penanda tangan supplier diingat per vendor
  var cur=x||{dari:o.dari||fuMonth()+'-01',sampai:o.sampai||fuToday(),noPo:o.noPo||po[0][0],kapal:'',gl:sig.gl||'',
    buat:sig.buat||(S.user&&S.user.name)||'',supplier:o.noPo?supNm(o.noPo):supNm(po[0][0]),dept:sig.dept||''};
  var poOpt=po.map(function(m){ var v=bastVendor(m[0]);
    return [m[0],m[0]+' · '+(v.full||v.kode||'supplier belum diisi')+(v.text?' · '+v.text:'')]; });
  if(o.noPo&&!po.some(function(m){ return String(m[0])===String(o.noPo); })) poOpt.unshift([o.noPo,o.noPo]);
  modal(x?'EDIT BAST PO KAPAL':'BAST PO KAPAL BARU',
    '<div class="tf"><div class="tf-g2">'+fldH('bpA','Dari',cur.dari,{type:'date'})+fldH('bpB','Sampai',cur.sampai,{type:'date'})+'</div>'+
    '<div class="field"><label for="bpPO">No. PO (dari Master PO)</label><select id="bpPO">'+opt(poOpt,cur.noPo)+'</select></div>'+
    fldH('bpKapal','Nama kapal',cur.kapal,{ph:'contoh: KING OCEAN'})+
    '<div class="tf-lb">Penandatangan</div><div class="tf-g2">'+
    fldH('bpGl','Diperiksa — GL Fuel',cur.gl)+fldH('bpBuat','Dibuat Oleh — Admin Fuel',cur.buat)+'</div>'+
    '<div class="tf-g2">'+fldH('bpSup','Mengetahui — pihak supplier',cur.supplier)+
    fldH('bpDept','Mengetahui — Dept. Head SCM',cur.dept)+'</div></div>',
    '<button class="btn ghost" data-close>Batal</button><span class="sp"></span><button class="btn ghost" id="bpSave">Simpan</button><button class="btn" id="bpPrint">Simpan & Print</button>');
  var md=$('#modalRoot .modal'); if(md) md.classList.add('m-lg');
  if(o.recv) $('#bpA').disabled=$('#bpB').disabled=true;
  if(o.noPo||x) $('#bpPO').disabled=true;
  else if(!x) $('#bpPO').onchange=function(){ $('#bpSup').value=supNm(this.value); };
  var simpan=function(cetak){
    var item={id:x?x.id:'bast-'+Date.now(),dibuat:x?x.dibuat:fuToday(),
      dari:$('#bpA').value,sampai:$('#bpB').value||$('#bpA').value,noPo:$('#bpPO').value,
      kapal:$('#bpKapal').value.trim(),gl:$('#bpGl').value.trim(),buat:$('#bpBuat').value.trim(),
      supplier:$('#bpSup').value.trim(),dept:$('#bpDept').value.trim()};
    if(o.recv) item.recv=o.recv;
    if(!item.dari||!item.noPo){ toast('Isi periode dan No. PO dulu'); return; }
    if(item.sampai<item.dari){ var t=item.dari; item.dari=item.sampai; item.sampai=t; }
    sup[bastVendor(item.noPo).kode]=item.supplier; lsSet('bastSig',{gl:item.gl,buat:item.buat,sup:sup,dept:item.dept});
    var w=cetak?bastWin():null; if(cetak&&!w) return;   // jendela dibuka saat klik, sesudah simpan browser memblokirnya
    run('apiBastSimpan',S.token,item).then(function(l){ F.bastList=l; closeModal(); toast(x?'BAST diperbarui':'BAST PO '+item.noPo+' tersimpan'); if(w) bastPrint((l||[]).filter(function(y){ return y.id===item.id; })[0]||item,w); (o.after||pgBast)(); })
      .catch(function(e){ if(w) w.close(); fail(e); });
  };
  $('#bpSave').onclick=function(){ simpan(false); }; $('#bpPrint').onclick=function(){ simpan(true); };
}
function bastWin(){
  var w=window.open('','_blank'); if(!w){ toast('Pop-up diblokir browser. Izinkan pop-up untuk situs ini.',6000); return null; }
  w.document.write('<p style="font-family:Arial;padding:40px;color:#555">Menyiapkan BAST PO KAPAL…</p>'); return w;
}
function bastPrint(x,w){
  w=w||bastWin(); if(!w) return;
  run('apiFuelList',S.token,'PENERIMAAN',x.dari,x.sampai).then(function(rows){
    /* BAST mencatat penerimaannya: tanggal yang sama bisa terbagi ke dua BA. Catatan lama tanpa daftar memakai periode */
    var mine=(rows||[]).filter(function(r){ return String(r.NO_PO||'').trim()===String(x.noPo).trim()&&(!x.recv||x.recv.indexOf(String(r.ID))>=0); });
    if(!mine.length){ w.close(); toast('Tidak ada penerimaan PO '+x.noPo+' pada periode itu',5000); return; }
    w.document.open(); w.document.write(bastPoHtml(mine,x.noPo,x.dari,x.sampai,x)); w.document.close();
    baPrintWin(w);
  }).catch(function(e){ w.close(); fail(e); });
}
function bastFeedbackBlob(fb){
  var data=String((fb&&fb.data)||''), m=/^data:([^;,]*)(;base64)?,([\s\S]*)$/.exec(data);
  if(!m) throw new Error('File feedback BA tidak terbaca.');
  var type=(fb&&fb.type)||m[1]||'application/octet-stream', raw=m[3], bytes;
  if(m[2]){ var bin=atob(raw.replace(/\s/g,'')); bytes=new Uint8Array(bin.length);
    for(var i=0;i<bin.length;i++) bytes[i]=bin.charCodeAt(i); }
  else bytes=new TextEncoder().encode(decodeURIComponent(raw));
  return new Blob([bytes],{type:type});
}
function bastOpenFeedback(x){
  /* Buka jendela saat klik (sebelum async) dan tampilkan lewat Blob URL.
     Iframe data: PDF tampil putih kosong di Chrome untuk BA yang sudah Selesai. */
  var w=window.open('','_blank'); if(!w){ toast('Pop-up diblokir browser. Izinkan pop-up untuk situs ini.',6000); return; }
  w.document.write('<!doctype html><title>Feedback BA</title><p style="font-family:Arial;padding:40px;color:#555">Memuat feedback BA…</p>'); w.document.close();
  run('apiBastFeedback',S.token,x.id).then(function(fb){
    var url=URL.createObjectURL(bastFeedbackBlob(fb));
    /* Navigasi langsung ke Blob: iframe blob: diblokir CSP halaman (default-src 'self',
       tanpa frame-src blob:) sehingga PDF tampil putih kosong walau file ada. */
    w.location.href=url;
  }).catch(function(e){
    try{ w.document.open(); w.document.write('<!doctype html><title>Feedback BA</title><p style="font-family:Arial;padding:40px;color:#b91c1c">Feedback BA gagal dimuat. '+esc((e&&e.message)||e)+'</p>'); w.document.close(); }catch(_){}
    fail(e);
  });
}

function bastPoDialog(r0){
  var po=(F.init&&F.init.po)||[];
  if(!po.length){ toast('Master PO masih kosong. Upload Master PO dulu di Upload data.',5000); return; }
  var sig=lsGet('bastSig')||{kapal:'',gl:'',buat:'',supplier:'',dept:''};
  var poOpt=po.map(function(x){ return [x[0],x[0]+' · '+(x[1]||'-')+(x[2]?' · '+x[2]:'')]; });
  var body='<div class="tf"><div class="tf-g2">'+fldH('bpA','Dari',r0[0],{type:'date'})+fldH('bpB','Sampai',r0[1],{type:'date'})+'</div>'+
    '<div class="field"><label for="bpPO">No. PO (dari Master PO)</label><select id="bpPO">'+opt(poOpt)+'</select></div>'+
    fldH('bpKapal','Nama kapal',sig.kapal,{ph:'contoh: ROYAL REY'})+
    '<div class="tf-sec"><div class="tf-lb">Penandatangan</div>'+
    '<div class="tf-g2">'+fldH('bpGl','Diperiksa — GL Fuel',sig.gl)+fldH('bpBuat','Dibuat Oleh — Admin Fuel',(sig.buat||(S.user&&S.user.name)||''))+'</div>'+
    '<div class="tf-g2">'+fldH('bpSup','Mengetahui — pihak supplier',sig.supplier)+fldH('bpDept','Mengetahui — Dept. Head SCM',sig.dept)+'</div></div>'+
    '<div class="hint">Dikirim = total Qty DO, Diterima = total Qty flow, per tanggal penerimaan PO itu. Untuk PDF pilih printer “Save as PDF”.</div></div>';
  modal('BAST PO KAPAL',body,'<button class="btn ghost" data-close>Batal</button><span class="sp"></span><button class="btn" id="bpGo">🖨 Cetak / PDF</button>');
  $('#bpGo').onclick=function(){
    var a=$('#bpA').value,b=$('#bpB').value||a,noPo=$('#bpPO').value;
    if(!a||!noPo){ toast('Isi periode dan No. PO dulu'); return; }
    if(b<a){ var t=a; a=b; b=t; }
    var sg={kapal:$('#bpKapal').value.trim(),gl:$('#bpGl').value.trim(),buat:$('#bpBuat').value.trim(),supplier:$('#bpSup').value.trim(),dept:$('#bpDept').value.trim()};
    lsSet('bastSig',sg);
    var w=window.open('','_blank'); if(!w){ toast('Pop-up diblokir browser. Izinkan pop-up untuk situs ini.',6000); return; }
    w.document.write('<p style="font-family:Arial;padding:40px;color:#555">Menyiapkan BAST PO KAPAL…</p>');
    run('apiFuelList',S.token,'PENERIMAAN',a,b).then(function(rows){
      var mine=(rows||[]).filter(function(r){ return String(r.NO_PO||'').trim()===String(noPo).trim(); });
      if(!mine.length){ w.close(); toast('Tidak ada penerimaan PO '+noPo+' pada periode itu',5000); return; }
      w.document.open(); w.document.write(bastPoHtml(mine,noPo,a,b,sg)); w.document.close(); closeModal();
      baPrintWin(w);
    }).catch(function(e){ w.close(); fail(e); });
  };
}
function bastPoHtml(rows,noPo,a,b,sg){
  var master=((F.init&&F.init.po)||[]).filter(function(x){ return String(x[0])===String(noPo); })[0]||[];
  var textSolar=String(master[2]||'');
  /* vendor otomatis dari PO: supplier Master PO boleh kode (PPN) atau nama lengkap SAP */
  var kode=poSupplierCode(master[1],textSolar)||poSupplierCode(rows[0]&&rows[0].TRANSPORTIR,'');
  var full=BAST_SUPPLIER[kode]||String(master[1]||'').replace(/^\d+\s+/,'').toUpperCase()||kode||'-';
  var jenis=/B50/i.test(textSolar)?'B50':/B0/i.test(textSolar)?'B0':'';
  var solar=jenis==='B50'?'BIOSOLAR':'SOLAR';
  var per={};
  rows.forEach(function(r){ var d=String(r.TANGGAL).slice(0,10); if(!per[d]) per[d]={kirim:0,terima:0};
    per[d].kirim+=Number(r.KAPASITAS)||0;
    var qf=(r.QTY_FLOW!==''&&r.QTY_FLOW!=null)?Number(r.QTY_FLOW):(Number(r.END_FLOW)-Number(r.START_FLOW));
    per[d].terima+=isFinite(qf)?qf:0; });
  var days=Object.keys(per).sort(), TK=0,TT=0;
  var trRows=days.map(function(d){ var x=per[d],dev=Math.round(x.terima)-Math.round(x.kirim); TK+=Math.round(x.kirim); TT+=Math.round(x.terima);
    return '<tr><td>'+baTgl(new Date(d+'T00:00:00'))+'</td><td class="c">'+esc(noPo)+'</td><td class="r">'+n0(Math.round(x.kirim))+'</td><td class="r">'+n0(Math.round(x.terima))+'</td><td class="r">'+(dev<0?'-'+n0(-dev):n0(dev))+'</td></tr>'; });
  var devT=TT-TK;
  var periode=a===b?baTgl(new Date(a+'T00:00:00')):baTgl(new Date(a+'T00:00:00'))+' s.d '+baTgl(new Date(b+'T00:00:00'));
  var now=new Date(), bw=baWordingCustom('bast',{dari:baKey(a,'-'),sampai:baKey(b,'-')});
  var sigCell=function(lab,nama,jabatan){ return '<td><div class="lab">'+lab+'</div><div class="sp"></div><div class="nm">'+esc(String(nama||'').toUpperCase())+'</div><div class="jb">'+esc(String(jabatan||'').toUpperCase())+'</div></td>'; };
  var ttl='<div class="ttl">'+esc(bw&&bw.judul?bw.judul:'LAPORAN PENERIMAAN SOLAR'+(jenis?' ('+jenis+')':''))+' DARI '+esc(full.replace(/^PT\.\s*/,''))+(sg.kapal?' ('+esc(sg.kapal.toUpperCase())+')':'')+'<br>PERIODE : '+periode+'<br>PT. PUTRA PERKASA ABADI - JOBSITE BIB</div>';
  var cols='<colgroup><col style="width:19%"><col style="width:19%"><col style="width:22%"><col style="width:22%"><col style="width:18%"></colgroup>';   // TOTAL tabel terpisah: lebar kolom harus sama
  var thead='<table class="dt">'+cols+'<thead><tr><th rowspan="2">TGL PENERIMAAN</th><th rowspan="2">PURCHASE ORDER</th><th colspan="2">QUANTITY (LITER)</th><th rowspan="2">DEVIASI (LITER)</th></tr>'+
    '<tr><th>'+solar+' DIKIRIM PT. '+esc(kode||'-')+'</th><th>'+solar+' DITERIMA PT.PPA</th></tr></thead><tbody>';
  var blocks=[{h:34,html:ttl}]; if(bw&&bw.perihal) blocks.push({h:8,html:'<p style="text-align:center;font-weight:bold">Perihal: '+esc(bw.perihal)+'</p>'}); if(bw&&bw.intro) blocks.push({h:14,html:'<p>'+esc(bw.intro)+'</p>'});
  for(var ci=0;ci<trRows.length;ci+=22){
    var chunk=trRows.slice(ci,ci+22);
    blocks.push({h:16+chunk.length*7,html:(ci?'<div style="font-weight:800;margin:8px 0 4px">Lanjutan</div>':'')+thead+chunk.join('')+'</tbody></table>'});
  }
  blocks.push({h:92,html:'<table class="dt">'+cols+'<tbody><tr class="tot"><td colspan="2">TOTAL</td><td class="r">'+n0(TK)+'</td><td class="r">'+n0(TT)+'</td><td class="r">'+(devT<0?'-'+n0(-devT):n0(devT))+'</td></tr></tbody></table>'+
    '<table class="sg"><tr>'+sigCell('Diperiksa,',sg.gl,bw?bw.job(0,'GL FUEL'):'GL FUEL')+
    '<td><div class="lab">Girimulya, '+baTgl(now)+'<br>Dibuat Oleh</div><div class="sp"></div><div class="nm">'+esc(String(sg.buat||'').toUpperCase())+'</div><div class="jb">ADMIN FUEL</div></td></tr>'+
    '<tr>'+sigCell('Mengetahui,',sg.supplier,bw?bw.job(2,full):full)+sigCell('Mengetahui,',sg.dept,bw?bw.job(3,'DEPT. HEAD SCM'):'DEPT. HEAD SCM')+'</tr></table>'});
  if(bw&&bw.penutup) blocks.push({h:10,html:'<p>'+esc(bw.penutup)+'</p>'});
  return baDoc('BAST PO KAPAL '+esc(noPo),baPaginate(blocks),
    '.bd{left:14mm;right:14mm}'+
    '.ttl{text-align:center;font-weight:bold;font-size:11.5pt;line-height:1.45;margin-bottom:8mm}'+
    'table.dt{width:100%;table-layout:fixed;border-collapse:collapse;font-size:9.5pt}table.dt th,table.dt td{border:1px solid #333;padding:1.1mm 1.8mm}'+
    'table.dt th{background:#D9EAF3;text-align:center;font-weight:bold}table.dt td.c{text-align:center}table.dt td.r{text-align:right}'+
    'table.dt tr.tot td{font-weight:bold}table.dt tr.tot td:first-child{text-align:center}'+
    'table.sg{width:100%;table-layout:fixed;border-collapse:collapse;margin-top:8mm}table.sg td{width:50%;vertical-align:top;text-align:center;padding:0 6mm 6mm}'+
    'table.sg .lab{font-style:italic;font-weight:bold;text-align:center}table.sg .sp{height:15mm}'+
    'table.sg .nm{width:64mm;max-width:100%;margin:0 auto;border-bottom:1px solid #111;font-weight:bold;text-align:center;min-height:5mm;padding-bottom:1mm}table.sg .jb{font-weight:bold;text-align:center;margin-top:1mm}');
}

function recvForm(r){
  var po=F.init.po, units=F.units||[];
  if(!F.units||!F.gl){ loading(true,'Memuat data unit…'); Promise.all([loadUnits(),runC('apiGlList',S.token).then(function(g){F.gl=g;})]).then(function(){loading(false); recvForm(r);}).catch(fail); return; }
  var gl=F.gl||[];
  var trs={}; (F.recvRows||[]).forEach(function(x){ if(x.TRANSPORTIR) trs[x.TRANSPORTIR]=1; });
  modal(r.ID?'EDIT PENERIMAAN':'FORM PENERIMAAN',
    '<div class="tf">'+
    (r.ID?'':'<div class="tf-sec"><div class="tf-lb">Jenis transaksi</div><div class="tf-g2"><div class="field"><label>Jenis</label><select id="pJenisForm">'+
      [['SOLAR','Penerimaan Solar'],['TRANSFER','Non-PO · Transfer'],['PASOK','Non-PO · Penerimaan / Penyedotan'],['LIMBAH','Non-PO · Pembuangan Limbah Biosolar']].map(function(x){return '<option value="'+x[0]+'">'+x[1]+'</option>';}).join('')+'</select></div></div></div>')+
    '<div class="tf-sec"><div class="tf-lb">Dokumen</div>'+
      '<div class="tf-g4">'+fldH('pTGL','Tanggal',r.TANGGAL,{type:'date'})+segH('pSH','Shift',[1,2],r.SHIFT)+fldH('pTR','Transportir',r.TRANSPORTIR,{ph:'PPN / SADP …',list:'dlTR'})+fldH('pDO','Kapasitas / Qty DO (L)',r.KAPASITAS,{num:1,ph:'0'})+'</div>'+
      '<div class="tf-g2 mt">'+fldH('pDOC','No. BA / dokumen',r.NO_DOKUMEN,{ph:'nomor saja, mis. 33587'})+fldH('pPO','No. PO',r.NO_PO,{list:'dlPO'})+'</div>'+
      '<datalist id="dlPO">'+po.map(function(x){return '<option value="'+esc(x[0])+'">'+esc(x[1])+'</option>';}).join('')+'</datalist>'+
      '<datalist id="dlTR">'+Object.keys(trs).sort().map(function(x){return '<option value="'+esc(x)+'">';}).join('')+'</datalist></div>'+
    '<div class="tf-sec"><div class="tf-lb">Unit</div>'+
      '<div class="tf-g2">'+fldH('pNP','No. polisi',r.NOPOL,{ph:'ketik / pilih no polisi',list:'dlNP'})+fldH('pDRV','Nama driver',r.DRIVER,{ph:'nama driver'})+'</div>'+
      '<datalist id="dlNP">'+units.map(function(u){return '<option value="'+esc(u.NOPOL)+'">'+esc(u.NO_LAMBUNG)+'</option>';}).join('')+'</datalist>'+
      '<div class="u-info" id="pUi"></div></div>'+
    '<div class="tf-sec"><div class="tf-lb">Sounding tera site</div>'+
      '<div class="tf-g3w">'+pairH('Tera site (cm)','pTD','pTB',r.TERA_DEPAN,r.TERA_BELAKANG)+'<div class="tf-qty"><small>Selisih depan / belakang</small><b id="pcSel">-</b></div><div class="tf-qty"><small>Selisih total</small><b id="pcSelT">-</b><span>cm</span></div></div></div>'+
    '<div class="tf-sec"><div class="tf-gjl">'+segH('pJL','Jalur',FCjalurOpts(JALUR_RCV,r.JALUR),FCjalurVal(JALUR_RCV,r.JALUR,F.lastJalurR))+segH('pVIS','Visual',['BERSIH','KERUH','BERAIR','LAINNYA'],r.VISUAL||'BERSIH')+fldH('pDEN','Density (kg/m³)',r.DENSITY,{num:1,ph:'845'})+fldH('pTMP','Temp. (°C)',r.TEMP,{num:1,ph:'30'})+'</div></div>'+
    '<div class="tf-sec"><div class="tf-lb">Storage</div><div id="pStoRows"></div>'+
      (r.ID?'':'<button type="button" class="btn ghost" id="pStoAdd">+ Tambah Storage</button>')+'<div id="pFl"></div></div>'+
    '<div class="tf-sec"><div class="tf-lb">Foto bukti</div><div class="tf-g3 foto-g3">'+
      fotoRowHtml('pFotoFlow','Foto Flow')+fotoRowHtml('pFotoSample','Foto Sample Solar')+fotoRowHtml('pFotoBa','Foto Actual BA')+'</div></div>'+
    '<div class="tf-sec">'+fldH('pKET','Keterangan',r.KETERANGAN,{ph:'opsional'})+'</div>'+
    '<div class="ana" id="pAna"></div>'+
    '<div class="apr hidden" id="pApr"><div class="an-h">APPROVAL GL <span>Analisa merah, wajib approval GL untuk menyimpan</span></div><div class="tf-g2">'+
      '<div class="field"><label for="pGL">GL yang approve</label>'+(gl.length?'<select id="pGL"><option value="">— pilih GL —</option>'+gl.map(function(g){return '<option value="'+esc(g.nama)+'"'+(g.nama===r.APPROVAL_GL?' selected':'')+'>'+esc(g.nama)+(g.jabatan?' · '+esc(g.jabatan):'')+'</option>';}).join('')+
        (r.APPROVAL_GL&&!gl.some(function(g){return g.nama===r.APPROVAL_GL;})?'<option selected>'+esc(r.APPROVAL_GL)+'</option>':'')+'</select>':'<input id="pGL" placeholder="nama GL (isi daftar di sheet GL)" value="'+esc(r.APPROVAL_GL||'')+'">')+'</div>'+
      fldH('pAN','Catatan approval',r.CATATAN_APPROVAL,{ph:'alasan diterima / tindak lanjut'})+'</div></div>'+
    '</div>',
    '<button class="btn ghost" data-close>Batal</button>'+(r.ID?'':'<button class="btn ghost" id="pDraft" title="Simpan dulu walau belum lengkap. Draft tidak masuk total &amp; laporan.">Simpan draft</button>')+'<span class="sp"></span><button class="btn" id="pSave">Simpan</button>');
  $('#modalRoot .modal').classList.add('m-lg');
  if($('#pJenisForm')) $('#pJenisForm').onchange=function(){ var v=this.value; if(v==='SOLAR') return;
    nonpoForm({TANGGAL:$('#pTGL').value||fuToday(),SHIFT:$('#pSH').value||1,JENIS:v,SUMBER:v==='PASOK'?'UNIT':'BIB'}); };
  /* Baris Storage: Storage | Flow awal | Flow akhir | Qty | Jam input awal | Jam input akhir.
     Qty diinput, flow akhir = flow awal + qty, flow awal baris berikut nyambung flow akhir sebelumnya. */
  var stoOpt=function(sel){ return '<option value="">— pilih —</option>'+opt(mtCodes().concat(sel&&mtCodes().indexOf(sel)<0?[sel]:[]),sel); };
  var stoRowHtml=function(x,first){
    var id=function(n){ return first?' id="'+n+'"':''; };
    return '<div class="sto-row">'+
      '<div class="field"><label>Storage</label><select class="sto-sel"'+id('pST')+'>'+stoOpt(x.STORAGE)+'</select></div>'+
      '<div class="field"><label>Flow awal</label><input class="sto-fa"'+id('pSF')+' inputmode="decimal" placeholder="0" value="'+esc(fv(x.START_FLOW))+'"'+(first?'':' readonly')+'></div>'+
      '<div class="field"><label>Flow akhir</label><input class="sto-fe"'+id('pEF')+' readonly value="'+esc(fv(x.END_FLOW))+'"></div>'+
      '<div class="field"><label>Qty (L)</label><input class="sto-q"'+id('pQF')+' inputmode="decimal" placeholder="0" value="'+esc(fv(x.QTY))+'"></div>'+
      '<div class="field"><label>Jam input awal</label><input class="sto-j1"'+id('pJ1')+' type="time" value="'+esc(fv(x.JAM_START))+'"></div>'+
      '<div class="field"><label>Jam input akhir</label><input class="sto-j2"'+id('pJ2')+' type="time" value="'+esc(fv(x.JAM_STOP))+'"></div>'+
      (first?'':'<button type="button" class="btn ghost sm sto-del" title="Hapus baris">×</button>')+'</div>'; };
  var stoExtra=[]; try{ stoExtra=JSON.parse(r.STO_ROWS||'[]')||[]; }catch(e){ stoExtra=[]; }
  var q0=(num(r.START_FLOW)!==''&&num(r.END_FLOW)!=='')?num(r.END_FLOW)-num(r.START_FLOW):'';
  $('#pStoRows').innerHTML=stoRowHtml({STORAGE:r.STORAGE||(!r.ID&&typeof jalurTandonOf==='function'?jalurTandonOf(FCjalurVal(JALUR_RCV,r.JALUR,F.lastJalurR)):r.STORAGE),START_FLOW:r.START_FLOW,END_FLOW:r.END_FLOW,QTY:q0,JAM_START:r.JAM_START,JAM_STOP:r.JAM_STOP},true)+
    (r.ID?'':stoExtra.map(function(x){ return stoRowHtml(x,false); }).join(''));
  var stoEls=function(){ return Array.prototype.slice.call(document.querySelectorAll('#pStoRows .sto-row')); };
  var stoData=function(){ return stoEls().map(function(el){ return {STORAGE:el.querySelector('.sto-sel').value,START_FLOW:el.querySelector('.sto-fa').value,END_FLOW:el.querySelector('.sto-fe').value,QTY:el.querySelector('.sto-q').value,JAM_START:el.querySelector('.sto-j1').value,JAM_STOP:el.querySelector('.sto-j2').value}; }); };
  var stoCalc=function(){ var rows=stoEls(), fa=num($('#pSF').value), tot=0, lastFe=''; rows.forEach(function(el){ var hid=String(el.querySelector('.sto-sel').value||'').toUpperCase()==='FS10'; el.querySelector('.sto-fa').type=hid?'password':'text'; el.querySelector('.sto-fe').type=hid?'password':'text'; }); var pf=$('#pFl'); if(pf) pf.classList.toggle('hidden',String($('#pST').value||'').toUpperCase()==='FS10');
    rows.forEach(function(el,i){ var q=num(el.querySelector('.sto-q').value), fe='';
      if(i>0) el.querySelector('.sto-fa').value=fa===''?'':fa;
      if(fa!==''&&q!==''){ fe=fa+q; tot+=q; }
      el.querySelector('.sto-fe').value=fe===''?'':fe; lastFe=fe; fa=fe; });
    return {n:rows.length,tot:tot,lastFe:lastFe}; };
  if($('#pStoAdd')) $('#pStoAdd').onclick=function(){ var rows=stoData(), used=rows.map(function(x){return x.STORAGE;});
    var nx=mtCodes().filter(function(c){ return used.indexOf(c)<0; })[0]||'';
    var div=document.createElement('div'); div.innerHTML=stoRowHtml({STORAGE:nx,JAM_START:rows.length?rows[rows.length-1].JAM_STOP:''},false);
    var row=div.firstChild; $('#pStoRows').appendChild(row);
    row.querySelectorAll('input,select').forEach(function(x){ x.addEventListener('input',function(){ calc(); }); });
    row.querySelector('.sto-del').onclick=function(){ row.remove(); calc(); };
    calc(); row.querySelector('.sto-q').focus(); };
  stoEls().slice(1).forEach(function(row){ var b=row.querySelector('.sto-del'); if(b) b.onclick=function(){ row.remove(); calc(); }; });
  var cur=function(){ var st=stoCalc(); return {KAPASITAS:$('#pDO').value,TERA_DEPAN:$('#pTD').value,TERA_BELAKANG:$('#pTB').value,START_FLOW:$('#pSF').value,END_FLOW:st.lastFe===''?'':String(st.lastFe),DENSITY:$('#pDEN').value,TEMP:$('#pTMP').value}; };
  var draft=function(){ var rows=stoData(); return Object.assign({},r,{TANGGAL:$('#pTGL').value,SHIFT:$('#pSH').value,TRANSPORTIR:$('#pTR').value,NOPOL:$('#pNP').value,DRIVER:$('#pDRV').value,NO_DOKUMEN:$('#pDOC').value,NO_PO:$('#pPO').value,
      VISUAL:$('#pVIS').value,JALUR:$('#pJL').value,STORAGE:$('#pST').value,JAM_START:$('#pJ1').value,JAM_STOP:$('#pJ2').value,KETERANGAN:$('#pKET').value,
      STO_ROWS:rows.length>1?JSON.stringify(rows.slice(1)):''},cur()); };
  var fx=function(x,d){ return x==null?'-':String(+x.toFixed(d)).replace('.',','); };
  var uiDraw=function(){ var np=$('#pNP').value.trim(), u=unitFind(np), el=$('#pUi');
    if(!np){ el.innerHTML='<span class="mu">Pilih no polisi, data tera terisi otomatis</span>'; el.className='u-info'; return u; }
    if(!u){ el.className='u-info bad'; el.innerHTML='<span>No polisi <b>'+esc(np)+'</b> belum terdaftar di DATA UNIT.</span><button type="button" class="btn sm" id="pUadd">+ Tambah unit</button>';
      $('#pUadd').onclick=function(){ var d=draft(); FCunitForm({NOPOL:np},function(){ recvForm(d); }); }; return u; }
    var exp=u.STATUS==='EXPIRED', kur=unitKurang(u);
    el.className='u-info'+(kur?' bad':exp?' warn':'');
    el.innerHTML='<div class="ui-g"><div><small>No lambung</small><b>'+esc(u.NO_LAMBUNG||'-')+'</b></div><div><small>T2 depan / belakang</small><b>'+fx(num(u.T2_DEPAN)===''?null:num(u.T2_DEPAN),1)+' / '+fx(num(u.T2_BELAKANG)===''?null:num(u.T2_BELAKANG),1)+'</b></div><div><small>Kepekaan depan / belakang</small><b>'+esc(String(u.KEP_DEPAN).replace('.',','))+' / '+esc(String(u.KEP_BELAKANG).replace('.',','))+'</b></div><div><small>Kalibrasi</small><b class="'+(exp?'neg':'')+'">'+(u.MASA_VALID?'s/d '+fdate(u.MASA_VALID):'-')+(exp?' · EXPIRED':'')+'</b></div>'+(kur?'<div class="u-full"><b class="neg u-ffi">Data tera unit belum lengkap, lengkapi unit dulu</b></div>':'')+'</div><button type="button" class="btn '+(kur?'':'ghost ')+'sm" id="pUed">'+(kur?'Lengkapi unit':'Edit unit')+'</button>';
    $('#pUed').onclick=function(){ var d=draft(); FCunitForm(u,function(){ recvForm(d); }); }; return u; };
  var calc=function(){ var st=stoCalc(), u=uiDraw(), c=recvCalc(cur(),u||{});
    $('#pcSel').textContent=(c.selD==null?'-':fx(c.selD,1))+' / '+(c.selB==null?'-':fx(c.selB,1)); $('#pcSelT').textContent=c.sel==null?'-':fx(c.sel,1);
    var bad=function(p){ return p!=null&&Math.abs(p)>FAME.dev; }, B=bTxt(c);
    var box=function(lab,val,p){ return '<div class="an'+(bad(p)?' bad':'')+'"><small>'+lab+'</small><b>'+val+'</b>'+(p==null?'':'<i>'+fpct(p)+'</i>')+'</div>'; };
    $('#pAna').innerHTML='<div class="an-h">ANALISA PENERIMAAN</div><div class="an-g">'+
      box('Volume sounding tera',c.vol==null?'-':n0(Math.round(c.vol))+' L')+box('Total qty flow',c.qty==null?'-':n0(Math.round(c.qty))+' L')+
      box('Deviasi actual (tera − flow)',c.devAct==null?'-':dev(Math.round(c.devAct))+' L',c.lost)+box('Deviasi DO (flow − DO)',c.devDo==null?'-':dev(c.devDo)+' L',c.devDoP)+box('Tera vs DO (tera − DO)',c.devTeraDo==null?'-':dev(Math.round(c.devTeraDo))+' L')+'</div>'+
      '<div class="an-b '+B.c+'"><div><small>Densitas @15°C</small><b>'+(c.d15==null?'-':fx(c.d15,1)+' kg/m³')+'</b></div><div class="an-s">'+esc(B.s)+'</div></div>'+
      ((bad(c.lost)||bad(c.devDoP))?'<div class="an-w">⚠ Deviasi di atas '+fpct(FAME.dev)+', cek sounding, flowmeter & dokumen</div>':'');
    var red=bad(c.lost)||bad(c.devDoP)||B.c==='bad'; $('#pApr').classList.toggle('hidden',!red); $('#pAna').dataset.red=red?'1':'';
    $('#pSave').textContent=red?'Simpan dengan approval':(st.n>1?'Simpan '+st.n+' baris':'Simpan'); };
  $('#modalRoot').querySelectorAll('input,select').forEach(function(x){x.addEventListener('input',function(){ calc(); });});
  var fl=flowLink({box:$('#pFl'),st:$('#pSF'),jl:function(){return $('#pJL').value;},d:function(){return $('#pTGL').value;},sh:function(){return $('#pSH').value;},id:r.ID&&String(r.ID).indexOf('ROW-')!==0?r.ID:'',isNew:!r.ID,rev:r});
  ['pJL','pSH'].forEach(function(id){ $('#'+id).addEventListener('input',fl.load); }); $('#pTGL').addEventListener('change',fl.load);
  /* tandon mengikuti setting tandon aktif jalur (server) pada form baru, sampai penerima memilih tandon sendiri */
  if(!r.ID&&typeof jalurTandonOf==='function'){
    var stTouched=false;
    $('#pST').addEventListener('input',function(){ stTouched=true; });
    $('#pJL').addEventListener('input',function(){
      if(stTouched) return;
      var t=jalurTandonOf($('#pJL').value);
      if(t&&mtCodes().indexOf(t)>=0) $('#pST').value=t;
    });
  }
  calc(); bindFotoRows(); FCfotoIsiForm(r); FCrecvForm(r);
  /* No BA auto tampil di form: nomor saja dilengkapi dari vendor (transportir/supplier PO) + tanggal;
     hasil auto mengikuti perubahan vendor/tanggal, nomor lengkap manual tidak disentuh. */
  var baAutoVal='';
  var baVendor=function(){ var m=((F.init&&F.init.po)||[]).filter(function(x){ return String(x[0])===String($('#pPO').value||'').trim(); })[0]||[];
    return poSupplierCode($('#pTR').value,'')||poSupplierCode(m[1],m[2]); };
  var baExpand=function(){ var el=$('#pDOC'), v=el.value.trim();
    var num=/^\d+$/.test(v)?v:(baAutoVal&&v===baAutoVal?v.split('/')[0]:'');
    if(!num) return;
    var out=baNoAuto(num,baVendor(),$('#pTGL').value);
    if(out!==v){ el.value=out; baAutoVal=out; } };
  ['pDOC','pTR','pPO','pTGL'].forEach(function(id){ var el=$('#'+id); if(el){ el.addEventListener('change',baExpand); el.addEventListener('blur',baExpand); } });
  if($('#pDraft')) $('#pDraft').onclick=function(){ FCdraftSave(r,draft(),this); };   // draft: boleh belum lengkap, tidak dihitung
  $('#pSave').onclick=function(){
    var d=draft(), u=unitFind(d.NOPOL);
    var rec={ID:r.ID||'',TANGGAL:d.TANGGAL,SHIFT:d.SHIFT,TRANSPORTIR:d.TRANSPORTIR,DRIVER:d.DRIVER,NO_LAMBUNG:u?u.NO_LAMBUNG:'',NOPOL:u?u.NOPOL:d.NOPOL,NO_DOKUMEN:d.NO_DOKUMEN,NO_PO:d.NO_PO,KAPASITAS:d.KAPASITAS,
      TERA_DEPAN:d.TERA_DEPAN,TERA_BELAKANG:d.TERA_BELAKANG,VISUAL:d.VISUAL,DENSITY:d.DENSITY,TEMP:d.TEMP,JALUR:d.JALUR,STORAGE:d.STORAGE,JAM_START:d.JAM_START,JAM_STOP:d.JAM_STOP,START_FLOW:d.START_FLOW,END_FLOW:d.END_FLOW,KETERANGAN:d.KETERANGAN};
    if(!rec.TANGGAL){toast('Tanggal wajib diisi');$('#pTGL').focus();return;}
    if(!rec.JALUR){toast('Jalur bongkar wajib diisi');var jb=document.querySelector('.seg[data-for="pJL"] button'); if(jb) jb.focus(); return;}
    var rows=stoData();
    for(var i=0;i<rows.length;i++){ if(!rows[i].STORAGE){toast('Storage wajib diisi');stoEls()[i].querySelector('.sto-sel').focus();return;} }
    var fa=num(rec.START_FLOW), fe=num(rec.END_FLOW);
    if(rows.length>1||rows.some(function(x){return num(x.QTY)!=='';})){
      if(fa===''){toast('Flow awal wajib diisi');$('#pSF').focus();return;}
      for(var j=0;j<rows.length;j++){ if(!(num(rows[j].QTY)>0)){toast('Qty tiap storage wajib diisi');stoEls()[j].querySelector('.sto-q').focus();return;} }
    }
    if((fa==='')!==(fe==='')){toast('Flow awal dan qty diisi dua-duanya, atau kosongkan dua-duanya');$('#pSF').focus();return;}
    if(fa!==''&&fe<fa){toast('Flow akhir lebih kecil dari awal');$('#pSF').focus();return;}
    if(!rec.NOPOL){toast('No polisi wajib diisi');$('#pNP').focus();return;}
    if(!fs10Row(rec)&&fl.editing()){ toast('Selesaikan revisi flow awal dulu'); return; }
    if(!fs10Row(rec)&&fl.blocked()){ toast('Flow awal beda dengan flow akhir sebelumnya. Klik Revisi flow awal',4000); return; }
    if(fs10Row(rec)){ rec.FLOW_PREV=''; rec.REV_ALASAN=''; rec.REV_GL=''; } else Object.assign(rec,fl.get());
    if(r._DRAFT_ID) rec.DRAFT_ID=r._DRAFT_ID;   // server menghapus draft ini setelah penerimaan tersimpan
    /* Pecah storage: satu dokumen jadi sebanyak baris storage. Kapasitas DO dan selisih tera dibagi
       sebanding qty tiap baris, supaya total DO, vol tera, dan deviasi tetap sama dengan total form. */
    var recs=[rec];
    if(rows.length>1){
      var totQ=rows.reduce(function(a,x){return a+num(x.QTY);},0), kap=num(rec.KAPASITAS), kapSisa=kap;
      var td=num(rec.TERA_DEPAN), tb=num(rec.TERA_BELAKANG), t2d=num(u&&u.T2_DEPAN), t2b=num(u&&u.T2_BELAKANG);
      recs=rows.map(function(x,i){ var sh=num(x.QTY)/totQ, k='';
        if(kap!==''){ k=i===rows.length-1?kapSisa:Math.round(kap*sh); kapSisa-=k; }
        var sc=function(v,t2){ return v===''?v:(t2===''?v:Math.round((t2+(v-t2)*sh)*100)/100); };
        return Object.assign({},rec,{ID:'',PECAH:1,STORAGE:x.STORAGE,START_FLOW:x.START_FLOW,END_FLOW:x.END_FLOW,
          JAM_START:x.JAM_START,JAM_STOP:x.JAM_STOP,KAPASITAS:k,
          TERA_DEPAN:td===''?rec.TERA_DEPAN:sc(td,t2d),TERA_BELAKANG:tb===''?rec.TERA_BELAKANG:sc(tb,t2b),
          FLOW_PREV:i===0?rec.FLOW_PREV:rows[i-1].END_FLOW,REV_ALASAN:i===0?rec.REV_ALASAN:'',REV_GL:i===0?rec.REV_GL:'',
          DRAFT_ID:i===0?rec.DRAFT_ID:''}); });
    }
    if(!u){ toast('Unit belum terdaftar, isi data unit dulu',3500); FCunitForm({NOPOL:rec.NOPOL},function(){ recvForm(d); }); return; }
    baExpand(); rec.NO_DOKUMEN=$('#pDOC').value.trim();
    var red=!!$('#pAna').dataset.red, gv=$('#pGL').value.trim();
    if(red&&!gv){ toast('Analisa merah: pilih GL yang approve dulu',3500); $('#pGL').focus(); return; }
    rec.APPROVAL_GL=red?gv:''; rec.CATATAN_APPROVAL=red?$('#pAN').value:''; recs.forEach(function(x){x.APPROVAL_GL=rec.APPROVAL_GL;x.CATATAN_APPROVAL=rec.CATATAN_APPROVAL;x.NO_DOKUMEN=rec.NO_DOKUMEN;});
    if(unitKurang(u)){ toast('Data tera unit '+u.NOPOL+' belum lengkap, lengkapi dulu',3500); FCunitForm(u,function(){ recvForm(d); }); return; }
    this.disabled=true;
    F.lastJalurR=rec.JALUR;
    run('apiFuelSave',S.token,'PENERIMAAN',recs).then(function(saved){return FCrecvFotoUpload(rec,saved);}).then(function(){closeModal();toast(recs.length>1?'Penerimaan tersimpan '+recs.length+' baris':'Penerimaan tersimpan');FCrecvSaved(rec);pgRecv();}).catch(function(e){toast('⚠ '+e.message,5000);}).finally(function(){var b=$('#pSave');if(b)b.disabled=false;});
  };
}
/* ---- DATA UNIT (sheet DATA UNIT di spreadsheet DATABASE UNLOADING) ---- */
function dtUnitForm(u,after){
  modal(u._row?'EDIT DATA UNIT':'TAMBAH DATA UNIT',
    '<div class="tf"><div class="tf-sec"><div class="tf-lb">Identitas</div><div class="tf-g3">'+fldH('uNL','No lambung',u.NO_LAMBUNG,{ph:'FT-1016'})+fldH('uUN','Unit',u.UNIT,{ph:'opsional'})+fldH('uNP','No polisi',u.NOPOL,{ph:'KT 1234 XX'})+'</div></div>'+
    '<div class="tf-sec"><div class="tf-lb">Tera T2 (surat tera)</div><div class="tf-g4">'+fldH('uTD','T2 depan (cm)',u.T2_DEPAN,{num:1})+fldH('uTB','T2 belakang (cm)',u.T2_BELAKANG,{num:1})+fldH('uKD','Kepekaan depan',u.KEP_DEPAN,{num:1,ph:'0,25'})+fldH('uKB','Kepekaan belakang',u.KEP_BELAKANG,{num:1,ph:'0,25'})+'</div></div>'+
    '<div class="tf-sec"><div class="tf-lb">Kalibrasi</div><div class="tf-g2">'+fldH('uTK','Tanggal kalibrasi',u.TGL_KALIBRASI,{type:'date'})+fldH('uMV','Masa valid s/d',u.MASA_VALID,{type:'date'})+'</div></div></div>',
    '<button class="btn ghost" id="uBack">'+(after?'Kembali':'Batal')+'</button><span class="sp"></span><button class="btn" id="uSave">Simpan unit</button>');
  $('#uBack').onclick=function(){ if(after) after(); else closeModal(); };
  $('#uTK').addEventListener('change',function(){ if(this.value&&!$('#uMV').value){ var d=new Date(this.value+'T00:00:00Z'); d.setUTCFullYear(d.getUTCFullYear()+2); d.setUTCDate(d.getUTCDate()-1); $('#uMV').value=d.toISOString().slice(0,10);} });
  $('#uSave').onclick=function(){ var b=this;
    var rec={_row:u._row||'',NO_LAMBUNG:$('#uNL').value,UNIT:$('#uUN').value,NOPOL:$('#uNP').value,T2_DEPAN:$('#uTD').value,T2_BELAKANG:$('#uTB').value,KEP_DEPAN:$('#uKD').value,KEP_BELAKANG:$('#uKB').value,TGL_KALIBRASI:$('#uTK').value,MASA_VALID:$('#uMV').value};
    if(!rec.NOPOL||!rec.NO_LAMBUNG){toast('No lambung & no polisi wajib diisi');return;}
    b.disabled=true;
    run('apiUnitSave',S.token,rec).then(function(list){ F.units=list; toast('Data unit tersimpan'); if(after) after(); else { closeModal(); if(S.page==='fu-unit') pgUnitDT(); } })
      .catch(function(e){toast('⚠ '+e.message,5000); b.disabled=false;});
  };
}
function pgUnitDT(){
  $('#page').innerHTML=(typeof FCrcvTabs==='function'?FCrcvTabs('fu-unit'):'')+pageH('Unit transportir','','<button class="btn-add" id="duAdd"><i>+</i>Tambah Unit</button>')+
    '<div class="kpis k3" id="duKpi"></div>'+
    '<div class="card tc'+tcCls('du')+'"><h3><span>Daftar truk</span><span class="tools"><input id="duQ" class="q" placeholder="Cari no lambung / no polisi…">'+tcBtn('du')+'</span></h3><div class="tbl-wrap" id="duTbl"><div class="empty">Memuat…</div></div></div>';
  $('#duAdd').onclick=function(){ dtUnitForm({}); };
  var draw=function(){ var q=($('#duQ').value||'').toUpperCase().trim();
    var L=(F.units||[]).filter(function(u){return !q||[u.NO_LAMBUNG,u.UNIT,u.NOPOL].join(' ').toUpperCase().indexOf(q)>=0;});
    var sx=function(x){return x===''||x==null?'<span class="mu">-</span>':String(x).replace('.',',');};
    $('#duTbl').innerHTML='<table class="dense"><thead><tr><th>No lambung</th><th>Unit</th><th>No polisi</th><th>T2 depan</th><th>T2 belakang</th><th>Kepekaan depan</th><th>Kepekaan belakang</th><th>Tgl kalibrasi</th><th>Masa valid</th><th>Sisa (hari)</th><th>Status</th><th></th></tr></thead><tbody>'+
      (L.map(function(u,i){ var ex=u.STATUS==='EXPIRED', inc=[u.T2_DEPAN,u.T2_BELAKANG,u.KEP_DEPAN,u.KEP_BELAKANG].some(function(x){return x===''||x==null;});
        return '<tr><td class="mono"><b>'+esc(u.NO_LAMBUNG)+'</b></td><td>'+esc(u.UNIT)+'</td><td class="mono">'+esc(u.NOPOL)+'</td><td class="r num">'+sx(u.T2_DEPAN)+'</td><td class="r num">'+sx(u.T2_BELAKANG)+'</td><td class="r num">'+sx(u.KEP_DEPAN)+'</td><td class="r num">'+sx(u.KEP_BELAKANG)+'</td>'+
          '<td>'+(u.TGL_KALIBRASI?fdate(u.TGL_KALIBRASI):'-')+'</td><td>'+(u.MASA_VALID?fdate(u.MASA_VALID):'-')+'</td><td class="r num'+(ex?' neg':'')+'">'+sx(u.SISA)+'</td>'+
          '<td class="c"><span class="chip '+(ex?'bad':inc?'warn':'ok')+'">'+(ex?'EXPIRED':inc?'DATA KURANG':'TERKALIBRASI')+'</span></td><td class="c"><button class="btn ghost sm" data-e="'+i+'">Edit</button></td></tr>';}).join('')||'<tr><td colspan="12" class="empty">Belum ada unit</td></tr>')+'</tbody></table>';
    tcOpt($('#duTbl table'),[5,6,7]);
    var A=F.units||[], nEx=A.filter(function(u){ return u.STATUS==='EXPIRED'; }).length, nInc=A.filter(function(u){ return u.STATUS!=='EXPIRED'&&[u.T2_DEPAN,u.T2_BELAKANG,u.KEP_DEPAN,u.KEP_BELAKANG].some(function(x){return x===''||x==null;}); }).length;
    $('#duKpi').innerHTML=kpiU('Truk',n0(A.length),'unit',L.length===A.length?'terdaftar':L.length+' sesuai pencarian')+kpiU('Tera habis',n0(nEx),'unit',nEx?'status EXPIRED, perlu kalibrasi ulang':'semua masih berlaku',nEx?'bad':'ok')+
      kpiU('Data tera kurang',n0(nInc),'unit',nInc?'T2 / kepekaan belum lengkap':'data lengkap',nInc?'warn':'ok');
    $('#duTbl').querySelectorAll('[data-e]').forEach(function(b){b.onclick=function(){dtUnitForm(L[+b.dataset.e]);};}); };
  $('#duQ').oninput=draw;
  loadUnits(true).then(function(){ if(S.page==='fu-unit') draw(); }).catch(fail);
}

/* ================== TRANSFER FS -> FT ================== */
function fs10Row(r){ return !!r&&[r.KE,r.DARI,r.STORAGE,r.ke,r.dari,r.storage,r.FT,r.ft].some(function(v){return String(v||'').trim().toUpperCase()==='FS10';}); }
function flowTampil(r,v){ return fs10Row(r)?'-':fn0(v); }
function flowExport(r,v){ return fs10Row(r)?'':v; }
function trfQty(r){ return (r.START_FLOW===''||r.END_FLOW===''||r.START_FLOW==null||r.END_FLOW==null)?(Number(r.QTY)||0):r.END_FLOW-r.START_FLOW; }
function trfDev(r){ var f=(r.START_FLOW===''||r.END_FLOW===''||r.START_FLOW==null||r.END_FLOW==null)?((r.QTY===''||r.QTY==null)?'':Number(r.QTY)):r.END_FLOW-r.START_FLOW; return (r.QTY_AWAL===''||r.QTY_AKHIR===''||r.QTY_AWAL==null||r.QTY_AKHIR==null||f==='')?'':r.QTY_AKHIR-(r.QTY_AWAL+f); }   // qty manual ikut deviasi bila flow kosong

/* ---- Transfer SAP: satu transfer = sepasang baris satu MD (asal -, tujuan +).
   Movement 312 = cancel: pasangan terbalik membatalkan transfer aktif tertua
   tanggal + dari + ke + qty sama. ---- */
function trfSapPairs(list){
  var byMd={}; (list||[]).forEach(function(x){ (byMd[x.md]=byMd[x.md]||[]).push(x); });
  var pairs=[];
  Object.keys(byMd).sort().forEach(function(md){
    var rows=byMd[md].slice().sort(function(a,b){return (parseInt(a.item,10)||0)-(parseInt(b.item,10)||0);});
    var used={};
    rows.forEach(function(x,i){ if(used[i]) return;
      var q=fn(x.qty); if(!q) return;
      for(var j=i+1;j<rows.length;j++){ if(used[j]) continue; var y=rows[j];
        if(Math.round(Math.abs(fn(y.qty)))===Math.round(Math.abs(q))&&Math.sign(fn(y.qty))===-Math.sign(q)&&(y.fm||'')===(x.fm||'')){
          used[i]=used[j]=1;
          var neg=q<0?x:y, pos=q<0?y:x;
          pairs.push({md:md,tanggal:String(x.tanggal||'').slice(0,10),dari:neg.storage,ke:pos.storage,
            qty:Math.abs(q),fm:x.fm||y.fm||'',shift:x.shift||y.shift||'',movement:String(x.movement||y.movement||'')});
          break; } }
    });
  });
  return pairs;
}
function trfSapIndex(list){
  var m={}, pairs=trfSapPairs(list);
  var key=function(t,d,k,q){return String(t||'').slice(0,10)+'|'+upCode(d)+'|'+upCode(k)+'|'+Math.round(Math.abs(Number(q)||0));};
  pairs.forEach(function(pr){
    if(pr.movement==='312'){ var k=key(pr.tanggal,pr.ke,pr.dari,pr.qty);
      if(!m[k]) m[k]={aktif:[],hist:[]};
      var awal=m[k].aktif.shift()||null; m[k].hist.push([awal,pr]); }
    else { var k2=key(pr.tanggal,pr.dari,pr.ke,pr.qty);
      if(!m[k2]) m[k2]={aktif:[],hist:[]}; m[k2].aktif.push(pr); }
  });
  return {idx:m,pairs:pairs,key:key};
}
function trfSapModal(info){
  var tbl=function(rows){ return '<table class="dense"><thead><tr><th>No Material Document</th><th>Tanggal</th><th>Dari</th><th>Ke</th><th class="r">Qty</th><th>FM</th><th>Shift</th><th>Status</th></tr></thead><tbody>'+
    rows.map(function(x){ return '<tr><td class="mono"><b>'+esc(x[0].md)+'</b></td><td>'+fdate(x[0].tanggal)+'</td><td class="c"><b>'+esc(x[0].dari)+'</b></td><td class="c"><b>'+esc(x[0].ke)+'</b></td><td class="r num">'+n0(x[0].qty)+'</td><td class="mono">'+esc(x[0].fm||'-')+'</td><td class="c">'+esc(String(x[0].shift||'-').replace('SHIFT-',''))+'</td><td>'+x[1]+'</td></tr>'; }).join('')+'</tbody></table>'; };
  var h=info&&info.aktif.length?tbl([[info.aktif[0],'Transfer']]):'<div class="empty" style="color:#b91c1c;font-weight:700">✕ Belum masuk SAP</div>';
  if(info&&info.hist.length){ var hr=[]; info.hist.forEach(function(pr){ if(pr[0]) hr.push([pr[0],'Transfer awal']); hr.push([pr[1],'Cancel']); });
    h+='<h3 style="margin:14px 0 8px">History cancel</h3>'+tbl(hr); }
  modal('Validasi Transfer SAP','<div class="tbl-wrap">'+h+'</div>','<button class="btn ghost" data-close>Tutup</button>'); }
/* ===== FORM REKAPAN REFUELING UNIT (PPA-LAC-F-FALOG-01A) ===== */
function rekChip(st){ return '<span class="bq '+(st==='APPROVE'?'ok':st==='DONE CHECK'||st==='Belum lengkap'?'warn':'bad')+'">'+esc(st)+'</span>'; }
function rekHistHtml(f){
  if(!f.hist||!f.hist.length) return '';
  var rows=f.hist.slice().reverse().map(function(h){ var d=new Date(h.t);
    return '<tr><td class="nowrap">'+d.toLocaleDateString('id-ID',{day:'2-digit',month:'short',year:'numeric'})+' '+p2(d.getHours())+'.'+p2(d.getMinutes())+'</td><td>'+esc(h.aksi)+'</td><td>'+esc(h.oleh||'-')+'</td></tr>'; }).join('');
  return '<div style="margin-top:14px"><b>Riwayat</b><div class="tbl-wrap" style="margin-top:8px"><table class="dense"><thead><tr><th>Waktu</th><th>Aksi</th><th>Oleh</th></tr></thead><tbody>'+rows+'</tbody></table></div></div>';
}
function rekQrs(f,fuelmen,px){
  var no=f.nomor||'', per='Form Refueling · Rekapitulasi Pengeluaran Solar '+f.ft+' Shift '+f.shift;
  var pembuat=f.created_by||((fuelmen||[])[0]||'');
  var list=pembuat?[{kunci:'REK|'+f.id+'|fuelman|'+pembuat,no:no,perihal:per,nama:pembuat,jabatan:'Fuelman',waktu:f.created_at}]:[];
  if(f.checked_by) list.push({kunci:'REK|'+f.id+'|admin',no:no,perihal:per,nama:f.checked_by,jabatan:'Admin Fuel',waktu:f.checked_at});
  return ttdQrs(list,px||84).then(function(qr){ return {list:list,qr:qr}; });
}
function rekapanPrint(f){
  var w=window.open('','_blank'); if(!w){ toast('Pop-up diblokir browser. Izinkan pop-up untuk situs ini.',6000); return; }
  w.document.write('<p style="font-family:Arial;padding:40px;color:#555">Menyiapkan rekapan…</p>');
  Promise.all([run('apiRekapanPrint',S.token,f.id),run('apiRekapanFt',S.token,f.ft,String(f.tanggal).slice(0,10),f.shift)])
    .then(function(v){ var pf=v[0], r=v[1]; r.form=pf;
      var fuelmen=(r.fuelmen&&r.fuelmen.length?r.fuelmen:(r.fuelman?[r.fuelman]:(pf.created_by?[pf.created_by]:[])));
      return rekQrs(pf,fuelmen,84).then(function(q){ w.document.open(); w.document.write(rekapanHtml(r,q.qr)); w.document.close(); });
    }).then(function(){
      baPrintWin(w);
    }).catch(function(e){ try{ w.close(); }catch(_){} fail(e); });
}
function rekPreviewHtml(f,r){
  var L=function(v){ return v==null||v===''?'—':n0(v)+' L'; };
  var N=function(v){ return v==null||v===''?'—':n0(v); };
  var snd=function(cm,q){ return q==null&&cm==null?'—':(q==null?'—':n0(q)+' L')+(cm==null?'':' ('+String(cm).replace('.',',')+' cm)'); };
  var kv=function(lab,val){ return '<div style="display:grid;grid-template-columns:134px 8px minmax(0,1fr);gap:2px;align-items:baseline;min-width:0"><span style="color:var(--muted);white-space:nowrap">'+lab+'</span><span>:</span><b style="min-width:0;overflow-wrap:break-word">'+val+'</b></div>'; };
  var rows=r.rows||[];
  var body=rows.length?rows.map(function(x,i){
    return '<tr><td class="c">'+(i+1)+'</td><td class="nowrap">'+esc(x.jam||'-')+'</td><td><b>'+esc(x.unit||'-')+'</b></td><td class="r num">'+(x.hm==null?'—':n0(x.hm))+'</td><td class="r num"><b>'+n0(x.liter)+'</b></td></tr>';
  }).join(''):'<tr><td class="empty" colspan="5">Tidak ada transaksi refueling pada form ini</td></tr>';
  return '<div style="margin-top:10px;border:1px solid var(--border);border-radius:12px;padding:10px 12px;font-size:12px;line-height:1.45">'+
    '<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:8px"><b style="font-size:13px">Isi Form Refueling</b><span style="color:var(--muted);font-size:11.5px">Preview sebelum cek admin</span></div>'+
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:3px 16px;margin-bottom:10px">'+
    kv('Fuel Truck',esc(r.ft||f.ft))+kv('Tanggal &amp; Shift',esc(fdate(r.tanggal||f.tanggal))+' · Shift '+(r.shift||f.shift))+
    kv('Penerimaan Solar',L(r.penerimaan))+kv('Flow Meter Awal',fs10Row(r)?'—':N(r.flowAwal))+
    kv('Sounding/Stock Awal',snd(r.sndAwal,r.stockAwal))+kv('Flow Meter Akhir',fs10Row(r)?'—':N(r.flowAkhir))+
    kv('Sounding/Stock Akhir',snd(r.sndAkhir,r.stockAkhir))+kv('Total Pengeluaran',L(r.pengeluaran)+(r.pengeluaran_sementara?' (sementara)':''))+
    kv('Deviasi',r.deviasi==null?'—':n0(r.deviasi)+' L')+kv('Lokasi',esc(r.lokasi||'—'))+
    kv('Operator',esc(f.operator||'—'))+kv('Fuelman',esc(f.created_by||r.fuelman||'—'))+
    kv('Fuelman pendamping',esc(f.fuelman_pendamping||'—'))+
    kv('Sounding closing form',snd(f.sounding_closing,f.sounding_qty))+'</div>'+
    '<div class="tbl-wrap" style="max-height:340px;overflow:auto"><table class="dense"><thead><tr><th>No</th><th>Jam</th><th>Kode Unit</th><th class="r">KM/HM</th><th class="r">Liter</th></tr></thead><tbody>'+body+
    '</tbody><tfoot><tr><td colspan="4" style="text-align:right"><b>Total Pengeluaran</b></td><td class="r num"><b>'+n0(r.pengeluaran)+' L</b></td></tr></tfoot></table></div>'+
    ((f.status==='DONE CHECK'||f.status==='APPROVE')?'':'<div style="color:var(--muted);margin-top:8px">Preview saja. Download / Print aktif setelah DONE CHECK Admin Fuel.</div>')+'</div>';
}
function rekapanDetail(f){
  if(!f) return;
  var belum=f.status==='MENUNGGU CHECK'&&f.lengkap===false;
  var canCheck=['ADMIN','SCM'].indexOf(roleAsli())>=0&&f.status==='MENUNGGU CHECK'&&!belum;
  modal('Form Rekapan · '+f.nomor,
    '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:6px"><span><b>'+esc(f.ft)+'</b></span><span>'+fdate(f.tanggal)+' · Shift '+f.shift+'</span>'+rekChip(f.status_tampil||f.status)+'</div><div id="rkTot" style="margin-bottom:6px"></div>'+
    '<div style="color:var(--muted)">Dibuat '+esc(f.created_by||'-')+' · Operator '+(esc(f.operator||'-'))+' · Fuelman pendamping '+(esc(f.fuelman_pendamping||'-'))+(f.sounding_closing!=null?' · Sounding closing '+esc(f.sounding_closing)+' cm'+(f.sounding_qty!=null?' = '+n0(f.sounding_qty)+' L':''):'')+(f.checked_by?' · Dicek '+esc(f.checked_by):'')+' · Print '+f.print_count+'×</div>'+
    '<div id="rkPreview" data-form="'+esc(f.id)+'"><div class="empty" style="margin-top:12px">Memuat isi form…</div></div>'+
    '<div id="rkQr"></div>'+rekHistHtml(f),
    '<button class="btn ghost" data-close>Tutup</button><span class="sp"></span>'+
    (canCheck?'<button class="btn ghost" id="rkCheck" disabled title="Lihat isi form dulu">DONE CHECK</button>':belum&&['ADMIN','SCM'].indexOf(roleAsli())>=0?rkbLockBtn('DONE CHECK'):'')+
    ((f.status==='DONE CHECK'||f.status==='APPROVE')?'<button class="btn" id="rkPrint">Download / Print</button>':rkbLockBtn('Download / Print')));
  var md=$('#modalRoot .modal'); if(md) md.classList.add('m-lg');
  if($('#rkCheck')) $('#rkCheck').onclick=function(){ run('apiRekapanCheck',S.token,f.id,'').then(function(v){ toast('DONE CHECK, form siap print'); rekapanDetail(v); if(S.page==='tp-rekapan') pgRekapan(); }).catch(fail); };
  if($('#rkPrint')) $('#rkPrint').onclick=function(){ rekapanPrint(f); };
  if(f.status==='DONE CHECK'||f.status==='APPROVE') rekQrs(f,f.created_by?[f.created_by]:[],76).then(function(q){ var el=$('#rkQr'); if(el) el.innerHTML=ttdRowHtml(q.list,q.qr); });
  var loadPreview=function(){
    var box=$('#rkPreview'); if(!box||box.dataset.form!==String(f.id)) return;
    box.innerHTML='<div class="empty" style="margin-top:12px">Memuat isi form…</div>';
    run('apiRekapanFt',S.token,f.ft,String(f.tanggal).slice(0,10),f.shift).then(function(r){
      var b=$('#rkPreview'); if(!b||b.dataset.form!==String(f.id)) return;
      var t=$('#rkTot'); if(t) t.innerHTML='Total Pengeluaran <b>'+n0(r.pengeluaran)+' L</b>'+(r.pengeluaran_sementara?' (sementara)':'')+' · Deviasi <b>'+(r.deviasi==null?'—':n0(r.deviasi)+' L')+'</b>';
      b.innerHTML=rekPreviewHtml(f,r);
      ['rkCheck'].forEach(function(id){ var btn=document.getElementById(id); if(btn){ btn.disabled=false; btn.removeAttribute('title'); } });
    }).catch(function(e){
      var b=$('#rkPreview'); if(!b||b.dataset.form!==String(f.id)) return;
      b.innerHTML='<div class="empty" style="margin-top:12px;color:#b91c1c"><b>Isi form gagal dimuat</b><span>'+esc(e.message||e)+'</span><button class="btn ghost" id="rkPreviewRetry">Coba lagi</button></div>';
      var retry=$('#rkPreviewRetry'); if(retry) retry.onclick=loadPreview;
    });
  };
  loadPreview();
}
function pgRekapan(){
  var el=$('#page'); if(!el) return;
  el.innerHTML=pageH('Form Refueling','',baSelHtml()+baWordingBtn('form-refueling')+'<button class="btn" id="rekNew">Buat Form</button>')+
    '<div id="rekBody"><div class="card"><div class="empty">Memuat form refueling…</div></div></div>';
  baSelBind(); $('#rekNew').onclick=rekapanDialog;
  run('apiRekapanForms',S.token).then(function(rows){
    rows=(Array.isArray(rows)?rows:[]).filter(function(f){ return !isTrfRekF(f); }); F.rekForms=rows; var body=$('#rekBody'); if(!body) return;
    if(!rows.length){
      body.innerHTML='<div class="card"><div class="empty"><b>Belum ada form refueling</b>'+
        '<span>Form dibuat per Fuel Truck per shift, lalu dicek Admin Fuel.</span>'+
        '<button class="btn" id="rekNew2">Buat Form</button></div></div>';
      $('#rekNew2').onclick=rekapanDialog; return;
    }
    body.innerHTML='<div class="card tc"><div class="tbl-wrap"><table class="dense"><thead><tr><th>Nomor</th><th>Tanggal</th><th>FT</th><th>Shift</th><th>Fuelman</th><th>Status</th><th class="r">Print</th></tr></thead><tbody>'+
      rows.map(function(f,i){ return '<tr data-rek="'+i+'" style="cursor:pointer"><td class="nowrap"><b>'+esc(f.nomor)+'</b></td><td class="nowrap">'+fdate(f.tanggal)+'</td><td><b>'+esc(f.ft)+'</b></td><td class="c">'+f.shift+'</td><td>'+esc(f.created_by||'-')+'</td><td>'+rekChip(f.status_tampil||f.status)+'</td><td class="r num">'+f.print_count+'×</td></tr>'; }).join('')+
      '</tbody></table></div></div>';
    body.querySelectorAll('[data-rek]').forEach(function(r){ r.onclick=function(){ rekapanDetail(F.rekForms[+r.dataset.rek]); }; });
  }).catch(function(e){
    var body=$('#rekBody');
    if(body){ body.innerHTML='<div class="card"><div class="empty"><b>Form refueling gagal dimuat</b><span>'+esc(e.message||e)+'</span>'+
      '<button class="btn" id="rekRetry">Coba lagi</button></div></div>'; $('#rekRetry').onclick=pgRekapan; }
    fail(e);
  });
}
function rekapanDialog(){
  var fts=stoList(function(x){return x.jenis==='FT'&&x.aktif;}).map(function(x){return x.kode;});
  var d0=(F.trfRng&&F.trfRng[1])||F.mtDay||fuToday();
  modal('Form Rekapan Refueling',
    '<div class="tf"><div class="field"><label>Fuel Truck</label><select id="rkFt">'+
    fts.map(function(k){return '<option>'+esc(k)+'</option>';}).join('')+'</select></div>'+
    '<div class="field"><label>Tanggal</label><input type="date" id="rkD" value="'+d0+'"></div>'+
    segH('rkShift','Shift',[1,2],F.trfShift||1)+
    '<div class="field"><label>Nama operator (opsional)</label><input id="rkOperator" placeholder="Kosongkan bila tidak ada"></div>'+
    '<div class="field"><label>Fuelman pendamping (opsional)</label><input id="rkPendamping" placeholder="Kosongkan bila tidak ada"></div>'+
    '<div class="field"><label>Sounding akhir (cm, wajib)</label><input id="rkSnd" type="number" step="0.1" placeholder="Liter otomatis dari tabel tera"></div>'+
    '</div>',
    '<button class="btn ghost" data-close>Batal</button><span class="sp"></span><button class="btn" id="rkGo">Buat &amp; Kirim</button>');
  $('#rkGo').onclick=function(){
    var ft=$('#rkFt').value, d=$('#rkD').value, sh=$('#rkShift').value;
    if(!ft||!d){ toast('Pilih Fuel Truck dan tanggal'); return; }
    if($('#rkSnd').value===''){ toast('Isi sounding akhir FT dulu'); return; }
    run('apiRekapanFormCreate',S.token,{ft:ft,tanggal:d,shift:+sh,operator:$('#rkOperator').value.trim(),fuelman_pendamping:$('#rkPendamping').value.trim(),sounding_closing:$('#rkSnd').value===''?null:Number($('#rkSnd').value)}).then(function(f){
      toast('Form '+f.nomor+' · '+(f.status_tampil||f.status)); if(S.page==='tp-rekapan') pgRekapan(); rekapanDetail(f);
    }).catch(fail);
  };
}
/* ===== PRINT REKAPAN TRANSFER (BA Transfer Stock) =====
   Dokumen per tanggal+shift, nomor otomatis 0001/FUEL/TRANSFER/XII/2026.
   Alur Rekapan Transfer (tetap approval GL): dibuat admin + pilih GL ->
   Approval Dokumen -> Admin DONE CHECK -> GL APPROVE -> baru bisa print. */
function isTrfRekF(f){ return String((f&&f.ft)||'').toUpperCase()==='TRANSFER'; }
function trfRekapGroup(rows){
  var byJ={}, perTandon={}, total=0;
  (rows||[]).forEach(function(r){
    var m=/([1-7])/.exec(String(r.jalur||'')), j=m?Number(m[1]):0;
    (byJ[j]=byJ[j]||[]).push(r);
    perTandon[r.dari]=(perTandon[r.dari]||0)+(Number(r.qty)||0);
    total+=Number(r.qty)||0;
  });
  Object.keys(byJ).forEach(function(j){ byJ[j].sort(function(a,b){
    var fa=a.flow_awal==null?Infinity:Number(a.flow_awal), fb=b.flow_awal==null?Infinity:Number(b.flow_awal);
    return fa-fb||String(a.ke||'').localeCompare(String(b.ke||''),'id',{numeric:true}); }); });
  var perJalur={}, flowAkhir={};
  [1,2,3,4,5,6,7,0].forEach(function(j){
    var rs=byJ[j]||[]; if(!rs.length&&j>3) return;
    perJalur[j]=rs.reduce(function(a,r){return a+(Number(r.qty)||0);},0);
    var ends=rs.map(function(r){return r.flow_akhir;}).filter(function(v){return v!=null;}).map(Number);
    flowAkhir[j]=ends.length?Math.max.apply(null,ends):null;
  });
  return {byJ:byJ,perTandon:perTandon,perJalur:perJalur,flowAkhir:flowAkhir,total:total};
}
function trfRekapDialog(){
  if(!F.gl){ loading(true,'Memuat…'); runC('apiGlList',S.token).then(function(g){F.gl=g;}).catch(function(){F.gl=[];}).then(function(){ loading(false); trfRekapDialog(); }); return; }
  var d0=(F.trfRng&&F.trfRng[0])||F.mtDay||fuToday();
  modal('Print Rekapan Transfer',
    '<div class="tf"><div class="field"><label>Tanggal</label><input type="date" id="trD" value="'+d0+'"></div>'+
    segH('trShift','Shift',[1,2],F.trfFShift||F.trfShift||1)+
    '<div class="field"><label>GL approval</label><select id="trGl"><option value="">— pilih GL —</option>'+
    (F.gl||[]).map(function(g){ var n=typeof g==='string'?g:(g.nama||g.name||''); return '<option>'+esc(n)+'</option>'; }).join('')+'</select></div>'+
    '<p style="color:var(--muted);margin:0">Dokumen masuk Approval Dokumen. Admin DONE CHECK, lalu GL approve, baru bisa print.</p></div>',
    '<button class="btn ghost" data-close>Batal</button><span class="sp"></span><button class="btn" id="trGo">Buat Rekapan</button>');
  $('#trGo').onclick=function(){
    var d=$('#trD').value, sh=+$('#trShift').value, gl=$('#trGl').value;
    if(!d){ toast('Pilih tanggal'); return; }
    if(!gl){ toast('Pilih GL approval dulu'); return; }
    run('apiRekapanFormCreate',S.token,{ft:'TRANSFER',tanggal:d,shift:sh,gl:gl}).then(function(f){
      toast('Rekapan Transfer '+f.nomor+' · '+(f.status_tampil||f.status)); trfRekapDetail(f);
    }).catch(fail);
  };
}
function trfRekapQrs(f,px){
  var no=f.nomor||'', per='Berita Acara Transfer Stock Shift '+f.shift;
  var list=[];
  if(f.created_by) list.push({kunci:'REK|TRANSFER|'+String(f.tanggal).slice(0,10)+'|'+f.shift+'|dibuat',no:no,perihal:per,nama:f.created_by,jabatan:'Admin Fuel',waktu:f.created_at});
  if(f.approved_by) list.push({kunci:'REK|TRANSFER|'+String(f.tanggal).slice(0,10)+'|'+f.shift+'|gl',no:no,perihal:per,nama:f.approved_by,jabatan:'GL Fuel',waktu:f.approved_at});
  return ttdQrs(list,px||84).then(function(qr){ return {list:list,qr:qr}; });
}
function trfRekapDetail(f){
  if(!f) return;
  var canCheck=['ADMIN','SCM'].indexOf(roleAsli())>=0&&f.status==='MENUNGGU CHECK';
  var canApprove=isGlUser()&&f.status==='DONE CHECK'&&rkbMine(f);
  modal('Rekapan Transfer · '+f.nomor,
    '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:6px"><span><b>Transfer Stock</b></span><span>'+fdate(f.tanggal)+' · Shift '+f.shift+'</span><span>GL '+esc(f.gl)+'</span>'+rekChip(f.status_tampil||f.status)+'</div>'+
    '<div id="trTot" style="margin-bottom:6px">Memuat rincian…</div>'+
    '<div style="color:var(--muted)">Dibuat '+esc(f.created_by||'-')+(f.checked_by?' · Dicek '+esc(f.checked_by):'')+(f.approved_by?' · Di-approve '+esc(f.approved_by):'')+' · Print '+f.print_count+'×</div>'+
    '<div id="trQr"></div>'+rekHistHtml(f),
    '<button class="btn ghost" data-close>Tutup</button><span class="sp"></span>'+
    (canCheck?'<button class="btn ghost" id="trCheck">DONE CHECK</button>':'')+
    (canApprove?'<button class="btn ghost" id="trApprove">APPROVE</button>':'')+
    (f.status==='APPROVE'?'<button class="btn" id="trPrint">Download / Print</button>':rkbLockBtn('Download / Print')));
  if($('#trCheck')) $('#trCheck').onclick=function(){ run('apiRekapanCheck',S.token,f.id,f.gl).then(function(v){ toast('DONE CHECK'); trfRekapDetail(v); if(S.page==='fu-rkb-approval') pgApprovalDokumen(); }).catch(fail); };
  if($('#trApprove')) $('#trApprove').onclick=function(){ run('apiRekapanApprove',S.token,f.id).then(function(v){ toast('APPROVE, rekapan siap print'); trfRekapDetail(v); if(S.page==='fu-rkb-approval') pgApprovalDokumen(); }).catch(fail); };
  if($('#trPrint')) $('#trPrint').onclick=function(){ trfRekapPrint(f); };
  if(f.status==='APPROVE') trfRekapQrs(f,76).then(function(q){ var el=$('#trQr'); if(el) el.innerHTML=ttdRowHtml(q.list,q.qr); });
  run('apiRekapanTransfer',S.token,String(f.tanggal).slice(0,10),f.shift).then(function(r){
    var g=trfRekapGroup(r.rows), t=$('#trTot'); if(!t) return;
    t.innerHTML='Total keluar <b>'+n0(g.total)+' L</b> · Jalur 1 <b>'+n0(g.perJalur[1]||0)+' L</b> · Jalur 2 <b>'+n0(g.perJalur[2]||0)+' L</b> · Jalur 3 <b>'+n0(g.perJalur[3]||0)+' L</b>'+
      '<br><span style="color:var(--muted)">Per tandon: '+Object.keys(g.perTandon).sort().map(function(k){return esc(k)+' '+n0(g.perTandon[k])+' L';}).join(' · ')+'</span>';
  }).catch(function(e){ var t=$('#trTot'); if(t) t.textContent='Rincian gagal dimuat: '+(e.message||e); });
}
function trfRekapPrint(f){
  var w=window.open('','_blank'); if(!w){ toast('Pop-up diblokir browser. Izinkan pop-up untuk situs ini.',6000); return; }
  w.document.write('<p style="font-family:Arial;padding:40px;color:#555">Menyiapkan rekapan transfer…</p>');
  Promise.all([run('apiRekapanPrint',S.token,f.id),run('apiRekapanTransfer',S.token,String(f.tanggal).slice(0,10),f.shift)])
    .then(function(v){ var pf=v[0];
      return trfRekapQrs(pf,84).then(function(q){ w.document.open(); w.document.write(trfRekapHtml(pf,v[1],q.qr)); w.document.close(); });
    }).then(function(){ baPrintWin(w); })
    .catch(function(e){ try{ w.close(); }catch(_){} fail(e); });
}
function trfRekapHtml(f,data,qr){ qr=qr||{}; var bw=baWordingCustom('rekapan-transfer',{tanggal:baTgl(new Date(String(f.tanggal).slice(0,10)+'T00:00:00')),shift:f.shift});
  var g=trfRekapGroup(data.rows||[]);
  var tgl=String(f.tanggal).slice(0,10), d=new Date(+tgl.slice(0,4),+tgl.slice(5,7)-1,+tgl.slice(8,10));
  var stamp=function(t){ return '<span style="display:inline-block;border:2px solid #15803d;color:#15803d;font-weight:800;padding:1px 8px;transform:rotate(-4deg);letter-spacing:1px">'+t+'</span>'; };
  var td='border:1px solid #999;padding:1px 3px';
  var head='<table><thead><tr><th>No</th><th>Dari</th><th>Ke</th><th>Flow Awal</th><th>Flow Akhir</th><th>Qty (L)</th></tr></thead><tbody>';
  var blocks=[{h:30,html:'<div style="text-align:center;font-weight:800;font-size:17px;letter-spacing:.5px">'+esc(bw&&bw.judul?bw.judul:'BERITA ACARA TRANSFER STOCK')+'</div>'+
    '<div style="text-align:center;font-size:12.5px;margin-bottom:12px">Nomor : <b>'+esc(f.nomor||'—')+'</b></div>'+(bw&&bw.perihal?'<p style="text-align:center;font-weight:bold">Perihal: '+esc(bw.perihal)+'</p>':'')+
    '<p style="font-size:12.5px">'+(bw&&bw.intro?esc(bw.intro):'Pada tanggal <b>'+baTgl(d)+'</b> Shift <b>'+f.shift+'</b> telah dilakukan transfer stock antar tangki dengan rincian sebagai berikut:')+'</p>'}];
  var jalur=[1,2,3].concat([4,5,6,7,0].filter(function(j){ return (g.byJ[j]||[]).length; }));
  jalur.forEach(function(j){
    var rs=g.byJ[j]||[], lab=j===0?'Tanpa Jalur':'Jalur '+j;
    var rows=rs.length?rs.map(function(r,i){ return '<tr><td style="'+td+';text-align:center">'+(i+1)+'</td><td style="'+td+'"><b>'+esc(r.dari)+'</b></td><td style="'+td+'"><b>'+esc(r.ke)+'</b></td>'+
      '<td style="'+td+';text-align:right">'+(fs10Row(r)||r.flow_awal==null?'—':n0(r.flow_awal))+'</td><td style="'+td+';text-align:right">'+(fs10Row(r)||r.flow_akhir==null?'—':n0(r.flow_akhir))+'</td>'+
      '<td style="'+td+';text-align:right"><b>'+n0(r.qty)+'</b></td></tr>'; })
      :['<tr><td style="'+td+';text-align:center;color:#777" colspan="6">Tidak ada transfer</td></tr>'];
    rows.push('<tr><td style="'+td+';text-align:right;font-weight:800" colspan="5">Total '+lab+'</td><td style="'+td+';text-align:right;font-weight:800">'+n0(g.perJalur[j]||0)+'</td></tr>');
    /* pecah per baris: label+header tabel diulang di lembar lanjutan, baris tidak kepotong */
    for(var i=0;i<rows.length;i+=24){
      var chunk=rows.slice(i,i+24);
      blocks.push({h:16+chunk.length*5.4,html:'<div style="font-weight:800;margin:14px 0 4px">'+lab+(i?' (lanjutan)':'')+'</div>'+head+chunk.join('')+'</tbody></table>'});
    }
  });
  var ringRows=Object.keys(g.perTandon).sort().length+7;
  blocks.push({h:14+ringRows*5.4,html:'<div style="font-weight:800;margin:16px 0 4px">Ringkasan</div><table><tbody>'+
    Object.keys(g.perTandon).sort().map(function(k){ return '<tr><td style="'+td+'">Total keluar dari tandon '+esc(k)+'</td><td style="'+td+';text-align:right"><b>'+n0(g.perTandon[k])+' L</b></td></tr>'; }).join('')+
    [1,2,3].map(function(j){ return '<tr><td style="'+td+'">Total keluar Jalur '+j+'</td><td style="'+td+';text-align:right"><b>'+n0(g.perJalur[j]||0)+' L</b></td></tr>'; }).join('')+
    [1,2,3].map(function(j){ var mx=(g.byJ[j]||[]).filter(function(r){return r.flow_akhir!=null&&Number(r.flow_akhir)===g.flowAkhir[j];})[0]; return '<tr><td style="'+td+'">Flow Akhir Jalur '+j+'</td><td style="'+td+';text-align:right"><b>'+(g.flowAkhir[j]==null||fs10Row(mx)?'—':n0(g.flowAkhir[j]))+'</b></td></tr>'; }).join('')+
    '<tr><td style="'+td+';font-weight:800">Total Shift '+f.shift+'</td><td style="'+td+';text-align:right;font-weight:800">'+n0(g.total)+' L</td></tr></tbody></table>'});
  var sig=function(lab,nama,jab,kunci,stampTxt){
    return '<div style="flex:1">'+lab+','+(nama?'<div style="margin-top:8px;text-align:center">'+(qr[kunci]||stamp(stampTxt))+
      '<div style="'+sigNameStyle('('+nama+')',12.5,28)+'">('+esc(nama)+')</div></div>':'<br><br>(............................)')+'<br>'+jab+'</div>';
  };
  blocks.push({h:42,html:'<div style="display:flex;justify-content:space-between;gap:24px;font-size:12.5px;margin-top:14px">'+
    sig('Dibuat oleh',f.created_by,bw?bw.job(0,'Admin Fuel'):'Admin Fuel','REK|TRANSFER|'+tgl+'|'+f.shift+'|dibuat','CREATED')+
    sig('Diperiksa / Approve',f.approved_by||f.gl,bw?bw.job(1,'Group Leader Fuel'):'Group Leader Fuel','REK|TRANSFER|'+tgl+'|'+f.shift+'|gl','APPROVE')+'</div>'});
  if(bw&&bw.penutup) blocks.push({h:10,html:'<p>'+esc(bw.penutup)+'</p>'});
  var now=new Date();
  return baDoc('Rekapan Transfer '+esc(f.nomor||''),baPaginate(blocks),
    'table{border-collapse:collapse;width:100%;font-size:11.5px}th{border:1px solid #999;padding:1px 3px;background:#eef2f7;text-align:left}',
    f.print_no?function(i,tot){ return '<span>PRINT-'+String(f.print_no).padStart(3,'0')+'</span><span>Hal '+(i+1)+'/'+tot+' · dicetak '+baTgl(now)+' '+p2(now.getHours())+':'+p2(now.getMinutes())+' · '+esc((S.user&&S.user.name)||'')+'</span>'; }:null);
}
function rekapanHtml(r,qr){ qr=qr||{}; var bw=baWordingCustom('form-refueling',{});
  var f=r.form||{};
  var L=function(v){ return v==null||v===''?'—':n0(v)+' L'; };
  var N=function(v){ return v==null||v===''?'—':n0(v); };
  var snd=function(s,q){ return q==null?'—':n0(q)+' L'+(s==null?'':' ('+String(s).replace('.',',')+' cm)'); };
  var kv=function(lab,val){ return '<div style="display:grid;grid-template-columns:150px 10px 1fr"><span>'+lab+'</span><span>:</span><b>'+val+'</b></div>'; };
  var stamp=function(t){ return '<span style="display:inline-block;border:2px solid #15803d;color:#15803d;font-weight:800;padding:1px 8px;transform:rotate(-4deg);letter-spacing:1px">'+t+'</span>'; };
  var pembuat=f.created_by||r.fuelman||'';
  var sigFuel=pembuat?'<div style="margin-top:8px;text-align:center">'+(qr['REK|'+f.id+'|fuelman|'+pembuat]||stamp('CREATED'))+'<div style="'+sigNameStyle('('+pembuat+')',12.5,28)+'">('+esc(pembuat)+')</div></div>'+(f.operator?'<div style="text-align:center;font-size:11px">Operator: '+esc(f.operator)+'</div>':'')+(f.fuelman_pendamping?'<div style="text-align:center;font-size:11px">Fuelman pendamping: '+esc(f.fuelman_pendamping)+'</div>':''):'<br><br>(............................)';
  var rows=r.rows||[];   // tabel menyesuaikan unit yang ada saja: tanpa baris kosong tetap, maks 50 unit (25 baris x 2 kolom) per lembar
  var cell=function(i){ var x=rows[i];
    return '<td style="border:1px solid #999;padding:1px 2px;text-align:center;width:30px">'+(x?(i+1):'')+'</td>'+
      '<td style="border:1px solid #999;padding:1px 2px">'+(x?esc(x.unit):'')+'</td>'+
      '<td style="border:1px solid #999;padding:1px 2px;text-align:right;width:68px">'+(x&&x.hm!=null?n0(x.hm):'')+'</td>'+
      '<td style="border:1px solid #999;padding:1px 2px;text-align:right;width:58px">'+(x?n0(x.liter):'')+'</td>'; };
  var groups=[]; for(var gi=0;gi<Math.max(rows.length,1);gi+=50) groups.push(gi);
  var now=new Date();
  var blocks=[{h:38,html:'<div style="text-align:center;font-weight:800;font-size:17px;letter-spacing:.5px">'+esc(bw&&bw.judul?bw.judul:'REKAPITULASI PENGELUARAN SOLAR')+'</div>'+(bw&&bw.perihal?'<p style="text-align:center;font-weight:bold">Perihal: '+esc(bw.perihal)+'</p>':'')+(bw&&bw.intro?'<p>'+esc(bw.intro)+'</p>':'')+
    '<div style="text-align:center;color:#555;font-size:11px">PPA-LAC-F-FALOG-01A</div>'+
    '<div style="text-align:center;font-size:12.5px;margin-bottom:12px">Nomor : <b>'+esc(f.nomor||'—')+'</b></div>'+
    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:5px 28px;font-size:12.5px;margin-bottom:12px">'+
    kv('Fuel Truck',esc(r.ft))+kv('Tanggal &amp; Shift',esc(fdate(r.tanggal))+' · Shift '+r.shift)+
    kv('Penerimaan Solar',L(r.penerimaan))+kv('Flow Meter Awal',fs10Row(r)?'—':N(r.flowAwal))+
    kv('Sounding/Stock Awal',snd(r.sndAwal,r.stockAwal))+kv('Flow Meter Akhir',fs10Row(r)?'—':N(r.flowAkhir))+
    kv('Sounding/Stock Akhir',snd(r.sndAkhir,r.stockAkhir))+kv('Total Pengeluaran',L(r.pengeluaran))+
    kv('Deviasi',r.deviasi==null?'—':n0(r.deviasi)+' L')+kv('Lokasi',esc(r.lokasi||'—'))+'</div>'}];
  var thead='<table><thead><tr><th>No</th><th>Kode Unit</th><th>KM/HM</th><th>Liter</th><th>No</th><th>Kode Unit</th><th>KM/HM</th><th>Liter</th></tr></thead><tbody>';
  groups.forEach(function(g0,gn){
    var gn2=Math.min(50,rows.length-g0), pr=Math.max(1,Math.ceil(gn2/2)), trs='';
    for(var i=0;i<pr;i++) trs+='<tr>'+cell(g0+i)+cell(g0+i+pr)+'</tr>';
    blocks.push({h:6+pr*4.1,html:(gn?'<div style="font-weight:800;margin:10px 0 4px">Rincian unit (lanjutan)</div>':'')+thead+trs+'</tbody></table>'});
  });
  blocks.push({h:40,html:'<div style="display:flex;justify-content:space-between;gap:24px;font-size:12.5px;margin-top:10px">'+
     '<div style="flex:1">Diserahkan Oleh,'+sigFuel+'<br>'+esc(bw?bw.job(0,'Fuelman'):'Fuelman')+'</div>'+
    '<div style="flex:1">Dicek Oleh,'+(f.checked_by?'<div style="margin-top:8px;text-align:center">'+(qr['REK|'+f.id+'|admin']||stamp('DONE CHECK'))+'<div style="'+sigNameStyle('('+f.checked_by+')',12.5,28)+'">('+esc(f.checked_by)+')</div></div>':'<br><br>(............................)')+'<br>Admin Fuel</div>'+
    '</div>'});
  if(bw&&bw.penutup) blocks.push({h:10,html:'<p>'+esc(bw.penutup)+'</p>'});
  return baDoc('Rekapan '+esc(f.nomor||r.ft),baPaginate(blocks,212),
    'table{border-collapse:collapse;width:100%;font-size:11px}th{border:1px solid #999;padding:1px 2px;background:#eef2f7}',
    f.print_no?function(i,tot){ return '<span>PRINT-'+String(f.print_no).padStart(3,'0')+'</span><span>Hal '+(i+1)+'/'+tot+' · dicetak '+baTgl(now)+' '+p2(now.getHours())+':'+p2(now.getMinutes())+' · '+esc((S.user&&S.user.name)||'')+'</span>'; }:null);
}

function pgTrfM(){
  var rcv=S.mode==='RECEIVING'; if(rcv&&FCrcvDeny('Transfer Stock')) return;   // web Receiving: form dan daftar yang sama, tab penerima di atas
  var d=F.mtDay||fuToday(), all=!!F.mtAll, me=String(S.user.name);
  $('#crumb').innerHTML='<b>TRANSFER STOCK</b>';
  $('#page').innerHTML=(rcv?FCrcvTabs('fu-trf'):'')+'<div class="mt-bar"><input type="date" id="mtD" value="'+d+'"><div class="mt-tg" id="mtTg"><button data-v="0"'+(all?'':' class="on"')+'>Punya saya</button><button data-v="1"'+(all?' class="on"':'')+'>Semua</button></div></div>'+
    FCtandonTransferHtml()+'<button class="mt-new" id="mtNew"><i>+</i>TRANSFER BARU</button>'+(rcv?'':'<button class="btn ghost" id="mtRekap" style="width:100%;margin-top:8px">Print Rekapan</button>')+'<div id="mtSum"></div><div id="mtList"><div class="empty">Memuat…</div></div>';
  $('#mtD').onchange=function(){ if(this.value){F.mtDay=this.value; pgTrfM();} };
  $('#mtTg').onclick=function(e){var b=e.target.closest('button'); if(!b) return; F.mtAll=b.dataset.v==='1'; pgTrfM();};
  FCtandonAktifBind();
  $('#mtNew').onclick=function(){ trfForm({TANGGAL:d,SHIFT:F.trfShift||1,PENGISIAN:F.trfP||1}); };
  if($('#mtRekap')) $('#mtRekap').onclick=trfRekapDialog;
  runC('apiFuelList',S.token,'TRANSFER',d,d).then(function(rows){ if(S.page!=='fu-trf') return;
    rows=rows.filter(function(r){return all||String(r.CREATED_BY)===me;})
      .sort(function(a,b){return b.SHIFT-a.SHIFT||b.PENGISIAN-a.PENGISIAN||String(b.CREATED_AT).localeCompare(String(a.CREATED_AT));});
    F.mtRows=rows; var tot=0,dv=0,nd=0;
    var h=rows.map(function(r,i){ var f=(r.START_FLOW===''||r.END_FLOW===''||r.START_FLOW==null||r.END_FLOW==null)&&(r.QTY===''||r.QTY==null)?'':trfQty(r), dx=trfDev(r), mine=String(r.CREATED_BY)===me;
      tot+=Number(f)||0; if(dx!==''){dv+=dx;nd++;}
      var sd=function(s,q){return q===''||q==null?'<span class="mu">-</span>':n0(q)+(s===''||s==null?'':'<br><small class="mu">'+String(s).replace('.',',')+' cm</small>');};
      return '<div class="mt-card'+(mine?' mine':'')+'"><div class="rt">'+esc(r.DARI)+' <span class="ar">→</span> '+esc(r.KE)+'<span class="bd">'+(r.JALUR?esc(jalurN(r.JALUR))+' · ':'')+'Shift '+r.SHIFT+' · Isi '+r.PENGISIAN+(r.JAM?' · '+esc(r.JAM):'')+'</span></div>'+
        '<dl><div><dt>Start flow</dt><dd>'+flowTampil(r,r.START_FLOW)+'</dd></div><div><dt>End flow</dt><dd>'+flowTampil(r,r.END_FLOW)+'</dd></div><div><dt>Qty flow</dt><dd><b>'+fn0(f)+'</b></dd></div>'+
        (r.KE&&!/^FS/i.test(r.KE)?'<div><dt>Stock awal</dt><dd>'+sd(r.SND_AWAL,r.QTY_AWAL)+'</dd></div><div><dt>Stock akhir</dt><dd>'+sd(r.SND_AKHIR,r.QTY_AKHIR)+'</dd></div><div><dt>Deviasi</dt><dd>'+fdev(dx)+'</dd></div>':'')+'</dl>'+
        (r.REV_ALASAN?'<div class="mt-x warn">Revisi flow awal'+(fs10Row(r)?'':' (sebelumnya '+n0(r.FLOW_PREV)+')')+' · '+esc(r.REV_ALASAN)+' · '+esc(r.REV_GL||'')+'</div>':'')+
        (r.APPROVAL_GL?'<div class="mt-x bad">Approval GL '+esc(r.APPROVAL_GL)+(r.ALASAN_GL?' · '+esc(r.ALASAN_GL):'')+'</div>':'')+
        '<div class="fo"><span>'+esc(r.CREATED_BY||'')+(r.KETERANGAN?' · '+esc(r.KETERANGAN):'')+'</span>'+(mine&&(!rcv||d>=FCaddDays(fuToday(),-1))?'<button class="btn ghost sm" data-e="'+i+'">Edit</button>':'')+'</div></div>';}).join('');
    $('#mtSum').innerHTML='<div class="mt-sum"><div><small>Transfer</small><b>'+rows.length+'</b></div><div><small>Total flow</small><b>'+n0(tot)+'</b></div><div><small>Deviasi</small><b>'+(nd?dev(dv):'-')+'</b></div></div>';
    $('#mtList').innerHTML=h||'<div class="empty">Belum ada transfer '+(all?'':'kamu ')+'di tanggal ini</div>';
    $('#mtList').querySelectorAll('[data-e]').forEach(function(b){b.onclick=function(){trfForm(F.mtRows[+b.dataset.e]);};});
  }).catch(fail);
}
function trfJalurNo(r){ var m=/([1-7])/.exec(String(r.JALUR||'')); return m?Number(m[1]):99; }
function trfJalurLabel(r){ var n=trfJalurNo(r); return n===99?'Tanpa jalur':'Jalur '+n; }
function trfSortJalur(a,b){
  var fa=(a.START_FLOW===''||a.START_FLOW==null)?Infinity:Number(a.START_FLOW);
  var fb=(b.START_FLOW===''||b.START_FLOW==null)?Infinity:Number(b.START_FLOW);
  return trfJalurNo(a)-trfJalurNo(b)
    || String(a.TANGGAL||'').localeCompare(String(b.TANGGAL||''))
    || (fa<fb?-1:fa>fb?1:0)
    || (Number(a.SHIFT)||0)-(Number(b.SHIFT)||0)
    || (Number(a.PENGISIAN)||0)-(Number(b.PENGISIAN)||0)
    || String(a.KE||'').localeCompare(String(b.KE||''),'id',{numeric:true});
}
function pgTrf(){
  if(S.mode==='TRANSFER'||S.mode==='RECEIVING'){ pgTrfM(); return; }
  var r0=F.trfRng||[fuToday(),fuToday()];
  $('#page').innerHTML=pageH('Transfer stock','Pengisian dari maintank (FS) ke FT','<button class="btn ghost" id="tfJalurXls" title="Export tanggal Dari: satu sheet per jalur, urut waktu/flow">⬇ Export Jalur</button> <button class="btn ghost" id="tfRekap">Print Rekapan</button> <button class="btn-add" id="tfNew"><i>+</i>Form Transfer</button>')+
    uiFilter({aria:'Filter transfer',cls:'rp-fb',fields:[uiFld('Dari','<input type="date" id="tfA" value="'+r0[0]+'">'),uiFld('Sampai','<input type="date" id="tfB" value="'+r0[1]+'">'),
      uiFld('Shift','<select id="tfShift"><option value="">All Shift</option><option value="1">Shift 1</option><option value="2">Shift 2</option></select>'),
      uiFld('Dari','<select id="tfFs"><option value="">Semua Dari</option></select>'),
      uiFld('Ke','<select id="tfFt"><option value="">Semua Ke</option></select>'),
      uiFld('Jalur','<select id="tfJalur"><option value="">Semua Jalur</option>'+[1,2,3,4,5,6,7].map(function(n){return '<option value="Jalur '+n+'">Jalur '+n+'</option>';}).join('')+'<option value="NONE">Tanpa jalur</option></select>'),
      '<label class="rd-fld q-fld"><span>Cari</span><input id="tfQ" class="q" placeholder="FS / FT / keterangan / input oleh…"></label>'],meta:'Rentang '+sdate(r0[0])+' – '+sdate(r0[1])})+
    '<div class="kpis k3" id="tfKpi"></div>'+
    '<div class="card tc'+tcCls('tf')+'">'+tcHead('Daftar transfer','',(['ADMIN','SCM','GL'].indexOf(roleAsli())>=0&&S.mode==='GENERAL'?"<button type=\"button\" class=\"btn ghost sm\" id=\"tfUbahDari\" disabled>Ubah Dari</button> ":'')+tcBtn('tf'),'tfN')+'<div class="tbl-wrap" id="tfTbl"><div class="empty">Memuat…</div></div></div>';
  $('#tfQ').value=F.trfQ||''; $('#tfShift').value=F.trfFShift||''; $('#tfJalur').value=F.trfFJalur||'';
  var ch=function(){var a=$('#tfA').value,b=$('#tfB').value||a; if(!a) return; if(b<a) b=a; F.trfRng=[a,b]; F.trfSel={}; pgTrf();};
  $('#tfA').onchange=ch; $('#tfB').onchange=ch;
  $('#tfRekap').onclick=trfRekapDialog;
  $('#tfJalurXls').onclick=function(){ trfJalurExport($('#tfA').value,F.trfFJalur||''); };
  FCtandonAktifBind();
  $('#tfNew').onclick=function(){ trfForm({TANGGAL:F.trfLastDay||fuToday(),SHIFT:F.trfShift||1,PENGISIAN:F.trfP||1}); };
  var draw=function(){
    var q=(F.trfQ||'').trim().toUpperCase();
    var rows=(F.trfRows||[]).filter(function(r){
      if(F.trfFShift&&String(r.SHIFT)!==String(F.trfFShift)) return false;
      if(F.trfFFs&&String(r.DARI||'').toUpperCase()!==F.trfFFs) return false;
      if(F.trfFFt&&String(r.KE||'').toUpperCase()!==F.trfFFt) return false;
      if(F.trfFJalur){ var jm=/([1-7])/.exec(String(r.JALUR||'')); if(F.trfFJalur==='NONE'){ if(jm) return false; } else if(!jm||'Jalur '+jm[1]!==F.trfFJalur) return false; }
      return !q||[r.DARI,r.KE,r.KETERANGAN,r.CREATED_BY,r.UPDATED_BY].join(' ').toUpperCase().indexOf(q)>=0;});
    rows.sort(trfSortJalur);   // berurutan tiap jalur: Jalur 1, 2, 3 dst, dalam jalur Start flow menaik, tanpa jalur terakhir
    F.trfView=rows; F.trfSel=F.trfSel||{};
    var selRows=rows.filter(function(r){return F.trfSel[r.ID];});
    var selAll=(F.trfRows||rows).filter(function(r){return F.trfSel[r.ID];});   // seleksi di luar filter tidak hilang diam-diam: totalnya tampil di tombol & keterangan
    var selQty=selAll.reduce(function(a,r){return a+trfQty(r);},0), selHidden=selAll.length-selRows.length;
    var ub=$('#tfUbahDari'); if(ub){ ub.disabled=!selAll.length; ub.textContent=selAll.length?('Ubah Dari ('+selAll.length+(selHidden?' · '+selHidden+' di luar filter':'')+')'):'Ubah Dari'; ub.title=selAll.length?selAll.length+' baris terpilih · total '+n0(selQty)+' L':''; }
    var tot=0, by={}, K={calc:0,d:0,red:0,apr:0}, dup={}, ndup=0, tvSeen={}; rows.forEach(function(r){var k=[r.TANGGAL,r.SHIFT,r.PENGISIAN,r.DARI,r.KE,r.START_FLOW,r.END_FLOW].join('|'); dup[k]=(dup[k]||0)+1;});
    (F.trfRows||rows).forEach(function(r){ var tvk=F.trfSap?F.trfSap.key(r.TANGGAL,r.DARI,r.KE,trfQty(r)):'', tvi=F.trfSap?F.trfSap.idx[tvk]:null, tvn=tvSeen[tvk]=(tvSeen[tvk]||0)+1;
      r._tv=tvi&&tvi.aktif[tvn-1]?{aktif:[tvi.aktif[tvn-1]],hist:tvi.hist}:(tvi?{aktif:[],hist:tvi.hist}:null); });   // alokasi validasi SAP dari seluruh rentang
    var rowHtml=function(r,i){var qq=trfQty(r); tot+=qq; by[r.DARI]=(by[r.DARI]||0)+qq;
      var dx=trfDev(r); if(r.APPROVAL_GL) K.apr++; if(dx!==''){ K.calc++; K.d+=dx; if(qq&&Math.abs(dx/qq)>DEV_LIM) K.red++; }   // same rule as the dashboard
      var sq=function(s,q){return '<td class="r num"'+(s===''||s==null?'':' title="Sounding '+String(s).replace('.',',')+' cm"')+'>'+fn0(q)+'</td>';};
      var isDup=dup[[r.TANGGAL,r.SHIFT,r.PENGISIAN,r.DARI,r.KE,r.START_FLOW,r.END_FLOW].join('|')]>1; if(isDup) ndup++;
      var tvInfo=r._tv;
      var tvCell='<td class="c" data-tv="'+i+'" title="Validasi SAP" style="cursor:pointer;font-weight:700;color:'+(F.trfSapErr?'#b45309':tvInfo&&tvInfo.aktif.length?'#15803d':'#b91c1c')+'">'+(F.trfSapErr?'?':tvInfo&&tvInfo.aktif.length?'✓':'✕')+'</td>';
      return '<tr class="rv-row" data-tf="'+i+'" title="Klik untuk detail"'+(isDup?' style="background:#fef3c7"':'')+'><td class="c"><input type="checkbox" data-tfsel="'+i+'"'+(F.trfSel[r.ID]?' checked':'')+' aria-label="Pilih baris"></td><td class="c">'+sdate(r.TANGGAL)+(isDup?' <span class="chip warn">DOBEL</span>':'')+'</td><td class="c">'+r.SHIFT+'</td><td class="c">'+r.PENGISIAN+'</td><td class="c"><b>'+esc(r.DARI)+'</b></td><td class="c"><b>'+esc(r.KE)+'</b></td><td class="c">'+esc(r.JALUR?jalurN(r.JALUR):'-')+'</td><td class="r num">'+flowTampil(r,r.START_FLOW)+'</td><td class="r num">'+flowTampil(r,r.END_FLOW)+'</td><td class="r num"><b>'+n0(qq)+'</b></td>'+
        '<td class="r num">'+(r.SND_AWAL===''||r.SND_AWAL==null?'<span class="mu">-</span>':String(r.SND_AWAL).replace('.',','))+'</td>'+sq('',r.QTY_AWAL)+'<td class="r num">'+(r.SND_AKHIR===''||r.SND_AKHIR==null?'<span class="mu">-</span>':String(r.SND_AKHIR).replace('.',','))+'</td>'+sq('',r.QTY_AKHIR)+'<td class="r">'+fdev(trfDev(r))+(r.APPROVAL_GL?' <span class="chip warn" title="'+esc(r.ALASAN_GL||'')+'">'+esc(r.APPROVAL_GL)+'</span>':'')+'</td><td>'+esc(r.KETERANGAN)+'</td><td>'+esc(r.CREATED_BY||r.UPDATED_BY||'')+'</td>'+tvCell+'</tr>';};
    var groups={}, gorder=[];
    rows.forEach(function(r,i){ var label=trfJalurLabel(r);
      if(!groups[label]){ groups[label]={label:label,n:trfJalurNo(r),html:'',count:0,tot:0,sel:0}; gorder.push(groups[label]); }
      var g=groups[label]; g.html+=rowHtml(r,i); g.count++; g.tot+=trfQty(r); if(F.trfSel[r.ID]) g.sel++; });
    gorder.sort(function(a,b){return a.n-b.n;});
    var thead=function(g){ return '<thead><tr><th class="c"><input type="checkbox" data-tfselall="'+esc(g.label)+'" aria-label="Pilih semua '+esc(g.label)+'"'+(g.count&&g.sel===g.count?' checked':'')+'></th><th>Tanggal</th><th>Shift</th><th>Pengisian</th><th>Dari</th><th>Ke</th><th>Jalur</th><th>Start flow</th><th>End flow</th><th>Qty</th><th>Sounding awal</th><th>Stock awal</th><th>Sounding akhir</th><th>Stock akhir</th><th>Deviasi</th><th>Keterangan</th><th>Input oleh</th><th>Validasi</th></tr></thead>'; };
    var sections=gorder.map(function(g){
      return '<div class="sec-h" style="position:sticky;left:0">'+esc(g.label)+' · '+g.count+' transfer · total '+n0(g.tot)+' L</div>'+
        '<table class="dense tf-t">'+thead(g)+'<tbody>'+g.html+'</tbody>'+
        '<tfoot><tr><td colspan="9">TOTAL '+esc(g.label)+' ('+g.count+' transfer)</td><td class="r num">'+n0(g.tot)+'</td><td colspan="8"></td></tr></tfoot></table>';
    }).join('');
    $('#tfTbl').innerHTML=sapErrHtml('Validasi Transfer SAP gagal dimuat',F.trfSapErr)+
      (sections||'<div class="empty">Belum ada transfer</div>')+
      (rows.length?'<div class="sec-h" style="position:sticky;left:0">TOTAL SEMUA ('+rows.length+' transfer) · '+n0(tot)+' L</div>':'');
    $('#tfTbl').querySelectorAll('table').forEach(function(t){ tcOpt(t,[7,8,10,11,12,13,15,16]); });
    $('#tfKpi').innerHTML=kpiU('Total transfer',n0(tot),'L',rows.length+' transfer · '+Object.keys(by).length+' FS')+
      kpiU('Deviasi transfer',K.calc?dev(Math.round(K.d)):'-',K.calc?'L':'',K.calc+' transfer dengan sounding awal &amp; akhir')+
      kpiU('Lewat 0,30%',n0(K.red),'transfer',K.apr?K.apr+' dengan approval GL':'tanpa approval GL',K.red?'bad':'ok');
    $('#tfN').textContent=rows.length+' baris'+(ndup?' · '+ndup+' dobel':'')+(selAll.length?' · terpilih '+selAll.length+' baris ('+n0(selQty)+' L)'+(selHidden?', '+selHidden+' di luar filter':''):'');
    $('#tfTbl').querySelectorAll('tr[data-tf]').forEach(function(tr){tr.onclick=function(){trfDetail(F.trfView[+tr.dataset.tf]);};});
    $('#tfTbl').querySelectorAll('input[data-tfsel]').forEach(function(cb){cb.onclick=function(ev){ev.stopPropagation(); var r=F.trfView[+cb.dataset.tfsel];
      if(cb.checked){ if(Object.keys(F.trfSel).length>=500){ cb.checked=false; toast('Maksimal 500 baris sekali Ubah Dari'); return; } F.trfSel[r.ID]=1; }
      else delete F.trfSel[r.ID]; draw();};});
    $('#tfTbl').querySelectorAll('input[data-tfselall]').forEach(function(sa){ sa.onclick=function(ev){ev.stopPropagation();
      var grows=rows.filter(function(r){return trfJalurLabel(r)===sa.dataset.tfselall;});
      if(sa.checked){ var sisa=500-Object.keys(F.trfSel).length, ambil=0;
        grows.forEach(function(r){ if(!F.trfSel[r.ID]&&ambil<sisa){ F.trfSel[r.ID]=1; ambil++; } });
        if(grows.some(function(r){return !F.trfSel[r.ID];})) toast('Dipilih sampai batas 500 baris sekali Ubah Dari',4000);
      } else grows.forEach(function(r){ delete F.trfSel[r.ID]; });   // lepas centang hanya bagian jalur ini; seleksi di luar filter tetap terhitung di tombol
      draw();};});
    $('#tfTbl').querySelectorAll('td[data-tv]').forEach(function(td){td.onclick=function(ev){ev.stopPropagation(); var r=F.trfView[+td.dataset.tv]; trfSapModal(r&&r._tv);};});
  };
  $('#tfQ').oninput=function(){F.trfQ=this.value; draw();};
  $('#tfShift').onchange=function(){F.trfFShift=this.value; draw();};
  $('#tfFs').onchange=function(){F.trfFFs=this.value; draw();};
  $('#tfFt').onchange=function(){F.trfFFt=this.value; draw();};
  $('#tfJalur').onchange=function(){F.trfFJalur=this.value; draw();};
  if($('#tfUbahDari')) $('#tfUbahDari').onclick=function(){
    var sel=(F.trfRows||[]).filter(function(r){return F.trfSel&&F.trfSel[r.ID];});   // termasuk yang tersembunyi filter
    if(!sel.length){ toast('Pilih baris dulu'); return; }
    if(sel.length>500){ toast('Maksimal 500 baris sekali Ubah Dari ('+sel.length+' terpilih)'); return; }
    var qty=sel.reduce(function(a,r){return a+trfQty(r);},0);
    var froms={}; sel.forEach(function(r){froms[r.DARI]=1;});
    var fsOpts=stoList(function(x){return x.aktif&&/^FS1[0-5]$/i.test(x.kode);}).map(function(x){return String(x.kode).toUpperCase();})
      .sort(function(a,b){return a.localeCompare(b,'id',{numeric:true});});   // opsi FS dari storages aktif, bukan daftar tetap
    if(!fsOpts.length){ toast('Tidak ada storage FS aktif'); return; }
    var openForm=function(dariSel){
      modal('Ubah Dari massal',
        '<p>'+sel.length+' baris terpilih · total qty <b>'+n0(qty)+' L</b></p>'+
        '<p class="mu">Dari sekarang: '+esc(Object.keys(froms).join(', '))+'</p>'+
        '<div class="field"><label>Ubah Dari menjadi</label><select id="tfDariBaru">'+fsOpts.map(function(x){return '<option'+(x===dariSel?' selected':'')+'>'+x+'</option>';}).join('')+'</select></div>',
        '<button class="btn ghost" data-close>Batal</button><span class="sp"></span><button class="btn" id="tfDariGo">Ubah '+sel.length+' baris</button>');
      $('#tfDariGo').onclick=function(){
        var dari=$('#tfDariBaru').value;
        // konfirmasi di modal yang sama: Batal kembali ke form (pilihan FS tidak hilang), bukan menutup form
        modal('Ubah Dari massal','<p>Ubah '+sel.length+' baris (total '+n0(qty)+' L) menjadi Dari <b>'+esc(dari)+'</b>?</p>',
          '<button class="btn ghost" id="tfDariBack">Kembali</button><span class="sp"></span><button class="btn" id="tfDariYes">Ya, lanjutkan</button>');
        $('#tfDariBack').onclick=function(){ openForm(dari); };
        $('#tfDariYes').onclick=function(){
          loading(true,'Mengubah…');
          run('apiTrfUbahDari',S.token,sel.map(function(r){return r.ID;}),dari).then(function(res){
            loading(false); closeModal(); F.trfSel={}; toast(res.updated+' baris diubah ke '+res.dari+' · '+n0(res.qty)+' L'); pgTrf();
          }).catch(function(e){ loading(false); toast('⚠ '+(e.message||e),5000); openForm(dari); });
        };
      };
    };
    openForm(fsOpts[0]);
  };
  Promise.all([runC('apiFuelList',S.token,'TRANSFER',r0[0],r0[1]),
    runC('apiTrfSapList',S.token,r0[0],r0[1]).catch(function(e){return {rows:[],_err:(e&&e.message)||String(e)};})]).then(function(x){ var rows=x[0];
    F.trfSapErr=(x[1]&&x[1]._err)||''; F.trfSap=trfSapIndex((x[1]&&x[1].rows)||[]);
    rows.sort(function(a,b){return String(b.TANGGAL).localeCompare(String(a.TANGGAL))||a.SHIFT-b.SHIFT||a.PENGISIAN-b.PENGISIAN||String(a.KE).localeCompare(String(b.KE),'id',{numeric:true});});
    F.trfRows=rows;
    var opts=function(id,vals,all,sel){ var seen={}; vals.forEach(function(v){v=String(v||'').trim().toUpperCase(); if(v) seen[v]=1;});
      if(sel) seen[sel]=1;
      $(id).innerHTML='<option value="">'+all+'</option>'+Object.keys(seen).sort(function(a,b){return a.localeCompare(b,'id',{numeric:true});})
        .map(function(v){return '<option value="'+esc(v)+'">'+esc(v)+'</option>';}).join('');
      $(id).value=sel||''; };
    opts('#tfFs',rows.map(function(r){return r.DARI;}),'Semua Dari',F.trfFFs);   // generik: semua nilai Dari/Ke di rentang, bukan hanya FS/FT
    opts('#tfFt',rows.map(function(r){return r.KE;}),'Semua Ke',F.trfFFt);
    draw(); }).catch(fail);
}
/* Export Jalur tandon transfer satu tanggal: satu sheet per jalur (1-7 yang ada datanya),
   baris urut shift -> jam -> flow awal; Flow Akhir baris sebelumnya harus jadi Flow Awal
   baris berikutnya, yang tidak sama ditandai LONCAT + selisihnya. */
function trfJalurExport(d,jalurSel){
  if(!d){ toast('Pilih tanggal Dari dulu'); return; }
  loading(true,'Menyiapkan export jalur…');
  run('apiFuelList',S.token,'TRANSFER',d,d).then(function(rows){
    var jamOf=function(r){ return String(r.JAM||'').slice(0,5)||String(r.CREATED_AT||'').slice(11,16); };
    var by={}; var tanpa=0;
    (rows||[]).forEach(function(r){
      var m=/([1-7])/.exec(String(r.JALUR||''));
      if(jalurSel==='NONE'){ if(m){ tanpa++; return; } (by['Tanpa jalur']=by['Tanpa jalur']||[]).push(r); return; }
      if(!m){ tanpa++; return; }
      var j='Jalur '+m[1]; if(jalurSel&&j!==jalurSel) return;
      (by[j]=by[j]||[]).push(r);
    });
    var jalur=Object.keys(by).sort();
    if(!jalur.length){ loading(false); toast('Tidak ada transfer '+(jalurSel==='NONE'?'tanpa jalur':jalurSel||'ber-jalur')+' tanggal '+fdate(d),4500); return; }
    var wb=XLSX.utils.book_new(), totLoncat=0;
    jalur.forEach(function(j){
      var list=by[j].slice().sort(function(a,b){
        var fa=(a.START_FLOW===''||a.START_FLOW==null)?Infinity:Number(a.START_FLOW);
        var fb=(b.START_FLOW===''||b.START_FLOW==null)?Infinity:Number(b.START_FLOW);
        return (fa<fb?-1:fa>fb?1:0)
          || (Number(a.SHIFT)||0)-(Number(b.SHIFT)||0)
          || String(jamOf(a)||'99:99').localeCompare(String(jamOf(b)||'99:99'))
          || String(a.CREATED_AT||'').localeCompare(String(b.CREATED_AT||''));
      });
      var aoa=[['No','Tanggal','Shift','Jam','Pengisian','Dari','Ke','Flow Awal','Flow Akhir','Qty Flow','Status Flow','Selisih Flow Awal']];
      var prevAkhir=null, tot=0;
      list.forEach(function(r,i){
        var awal=(r.START_FLOW===''||r.START_FLOW==null)?'':Number(r.START_FLOW);
        var akhir=(r.END_FLOW===''||r.END_FLOW==null)?'':Number(r.END_FLOW);
        var qty=trfQty(r); tot+=qty;
        var status=j==='Tanpa jalur'?'TANPA JALUR':'AWAL', selisih='';
        if(j!=='Tanpa jalur'&&prevAkhir!==null&&awal!==''){ selisih=awal-prevAkhir; status=selisih===0?'NYAMBUNG':'LONCAT'; if(selisih!==0) totLoncat++; }
        aoa.push([i+1,String(r.TANGGAL||d).slice(0,10),Number(r.SHIFT)||'',jamOf(r),Number(r.PENGISIAN)||'',r.DARI||'',r.KE||'',flowExport(r,awal),flowExport(r,akhir),qty,fs10Row(r)?'':status,flowExport(r,selisih)]);
        if(akhir!=='') prevAkhir=akhir;
      });
      aoa.push(['','','','','','','TOTAL','','',tot,'','']);
      var ws=XLSX.utils.aoa_to_sheet(aoa);
      ws['!cols']=[{wch:5},{wch:12},{wch:7},{wch:8},{wch:11},{wch:10},{wch:12},{wch:16},{wch:16},{wch:12},{wch:13},{wch:16}];
      XLSX.utils.book_append_sheet(wb,ws,j);
    });
    var nm='Transfer-Jalur-'+d+'.xlsx';
    XLSX.writeFile(wb,nm); loading(false);
    toast('Export '+nm+': '+jalur.join(', ')+(jalurSel==='NONE'?'':totLoncat?' · '+totLoncat+' LONCAT':' · flow nyambung semua')+(!jalurSel&&tanpa?' · '+tanpa+' tanpa jalur tidak ikut':''),5500);
  }).catch(fail);
}
function trfDetail(r){
  if(!r) return;
  var qq=trfQty(r);
  var kv=[['Tanggal',sdate(r.TANGGAL)+' · Shift '+esc(r.SHIFT)+' · Pengisian '+esc(r.PENGISIAN)],
    ['Dari → Ke',esc(r.DARI||'-')+' → '+esc(r.KE||'-')],['Jalur',esc(r.JALUR||'-')],
    ['Start flow',flowTampil(r,r.START_FLOW)],['End flow',flowTampil(r,r.END_FLOW)],['Qty',n0(qq)+' L'],
    ['Sounding awal',r.SND_AWAL===''||r.SND_AWAL==null?'-':String(r.SND_AWAL).replace('.',',')+' cm'],
    ['Stock awal',fn0(r.QTY_AWAL)],
    ['Sounding akhir',r.SND_AKHIR===''||r.SND_AKHIR==null?'-':String(r.SND_AKHIR).replace('.',',')+' cm'],
    ['Stock akhir',fn0(r.QTY_AKHIR)],['Deviasi',fdev(trfDev(r))],
    ['Keterangan',esc(r.KETERANGAN||'-')],['Input oleh',esc(r.CREATED_BY||r.UPDATED_BY||'-')]];
  if(r.UPDATED_BY&&r.CREATED_BY&&r.UPDATED_BY!==r.CREATED_BY) kv.push(['Diedit oleh',esc(r.UPDATED_BY)]);
  modal('Detail transfer','<table class="kv-t">'+kv.map(function(x){return '<tr><td>'+x[0]+'</td><td>'+x[1]+'</td></tr>';}).join('')+'</table>',
    '<button class="btn ghost" data-close>Tutup</button><span class="sp"></span><button class="btn ghost" id="tfdD">Hapus</button><button class="btn" id="tfdE">Edit</button>');
  $('#tfdE').onclick=function(){ closeModal(); trfForm(r); };
  $('#tfdD').onclick=function(){ closeModal(); delBtn('TRANSFER',r.ID,pgTrf)(); };
}
/* ================== NON-PO: penerimaan / transfer tanpa PO ke maintank atau FT ================== */
function npJenisLabel(j){ return j==='PASOK'?'PENERIMAAN':j==='LIMBAH'?'PEMBUANGAN LIMBAH BIOSOLAR':(j||'-'); }
function pgNonPo(){
  if(!modeOk('fu-nonpo')){ $('#page').innerHTML='<div class="empty">Menu ini hanya untuk Mode General dan penerima lapangan.</div>'; return; }
  var r0=F.npRng||[fuMonth()+'-01',fuToday()];
  $('#page').innerHTML=(typeof FCrcvTabs==='function'?FCrcvTabs('fu-nonpo'):'')+pageH('Non-PO','','<button class="btn-add" id="npNew"><i>+</i>Form Penerimaan</button>')+
    uiFilter({aria:'Filter Non-PO',cls:'rp-fb',presets:'<div class="seg rd-presets" id="npSeg" role="group" aria-label="Jenis">'+[['','Semua'],['TRANSFER','Transfer'],['PASOK','Penerimaan'],['LIMBAH','Limbah']].map(function(x){ return '<button type="button" data-npj="'+x[0]+'"'+((F.npJ||'')===x[0]?' class="on" aria-pressed="true"':' aria-pressed="false"')+'>'+x[1]+'</button>'; }).join('')+'</div>'+
        '<select id="npJ" class="hidden" aria-hidden="true" tabindex="-1"><option value="">Semua jenis</option><option value="TRANSFER">TRANSFER</option><option value="PASOK">PENERIMAAN</option><option value="LIMBAH">LIMBAH</option></select>',
      fields:[uiFld('Dari','<input type="date" id="npA" value="'+r0[0]+'">'),uiFld('Sampai','<input type="date" id="npB" value="'+r0[1]+'">'),
      '<label class="rd-fld q-fld"><span>Cari</span><input id="npQ" class="q" placeholder="Storage / No. BA / alasan / unit…"></label>'],meta:'Rentang '+sdate(r0[0])+' – '+sdate(r0[1])})+
    '<div class="kpis k3" id="npKpi"></div>'+(typeof FCnpDraftCard==='function'?FCnpDraftCard():'')+
    '<div class="card tc'+tcCls('np')+'">'+tcHead('Daftar Non-PO','',tcBtn('np'),'npN')+'<div class="tbl-wrap" id="npTbl"><div class="empty">Memuat…</div></div></div>';
  $('#npQ').value=F.npQ||''; $('#npJ').value=F.npJ||'';
  var ch=function(){var a=$('#npA').value,b=$('#npB').value||a; if(!a) return; if(b<a) b=a; F.npRng=[a,b]; pgNonPo();};
  $('#npA').onchange=ch; $('#npB').onchange=ch;
  $('#npNew').onclick=function(){ recvForm({TANGGAL:fuToday(),SHIFT:1,VISUAL:'BERSIH'}); };   // satu form dengan penerimaan, jenis dipilih di dalam form
  var draw=function(){
    var q=(F.npQ||'').trim().toUpperCase(), j=F.npJ||'';
    var rows=(F.npRows||[]).filter(function(r){ if(j&&r.JENIS!==j) return false;
      return !q||[r.DARI,r.KE,r.NO_DOKUMEN,r.ALASAN,r.UNIT_SUMBER,r.SUMBER,r.JALUR,r.CREATED_BY].join(' ').toUpperCase().indexOf(q)>=0; });
    F.npView=rows; var totT=0,totP=0,totL=0, dup={}, ndup=0; rows.forEach(function(r){var k=[r.TANGGAL,r.SHIFT,r.JENIS,r.DARI,r.KE,r.QTY].join('|'); dup[k]=(dup[k]||0)+1;});
    var h=rows.map(function(r,i){ var qq=Number(r.QTY)||0; if(r.JENIS==='TRANSFER') totT+=qq; else if(r.JENIS==='LIMBAH') totL+=qq; else totP+=qq;
      var isDup=dup[[r.TANGGAL,r.SHIFT,r.JENIS,r.DARI,r.KE,r.QTY].join('|')]>1; if(isDup) ndup++;
      return '<tr class="rv-row" data-np="'+i+'" title="Klik untuk detail"'+(isDup?' style="background:#fef3c7"':'')+'><td>'+fdate(r.TANGGAL)+(isDup?' <span class="chip warn">DOBEL</span>':'')+'</td><td class="c">'+r.SHIFT+'</td><td class="c"><span class="chip '+(r.JENIS==='PASOK'?'ok':r.JENIS==='LIMBAH'?'warn':'info')+'">'+esc(npJenisLabel(r.JENIS))+'</span></td>'+
        '<td class="c"><b>'+esc(r.DARI||r.UNIT_SUMBER||'(luar)')+'</b> → <b>'+esc(r.KE||'LIMBAH')+'</b></td><td>'+(r.JENIS==='PASOK'?esc(r.SUMBER||'')+(r.UNIT_SUMBER?' · <span class="mono">'+esc(r.UNIT_SUMBER)+'</span>':''):'<span class="mu">-</span>')+'</td>'+
        '<td class="c">'+esc(r.JALUR||'-')+'</td><td class="r num"><b>'+n0(qq)+'</b></td><td class="mono">'+esc(r.NO_DOKUMEN||'')+'</td><td>'+esc(r.ALASAN||'')+(r.KETERANGAN?' <small class="mu">· '+esc(r.KETERANGAN)+'</small>':'')+'</td><td>'+esc(r.CREATED_BY||'')+'</td><td class="c">'+(r.FOTO_ADA?'Ada':'-')+'</td>'+
        '</tr>';}).join('');
    $('#npTbl').innerHTML='<table class="dense"><thead><tr><th>Tanggal</th><th>Shift</th><th>Jenis</th><th>Dari → Ke</th><th>Sumber</th><th>Jalur</th><th>Qty (L)</th><th>No. BA</th><th>Alasan</th><th>Input oleh</th><th>Foto</th></tr></thead><tbody>'+(h||'<tr><td colspan="11" class="empty">Belum ada data Non-PO</td></tr>')+
      '</tbody><tfoot><tr><td colspan="6">TOTAL ('+rows.length+')</td><td class="r num">'+n0(totT+totP+totL)+'</td><td colspan="5"><span class="pill">TRANSFER '+n0(totT)+'</span> <span class="pill">PENERIMAAN '+n0(totP)+'</span> <span class="pill">LIMBAH '+n0(totL)+'</span></td></tr></tfoot></table>';
    tcOpt($('#npTbl table'),[9,10]);
    var nT=rows.filter(function(r){return r.JENIS==='TRANSFER';}).length, nL=rows.filter(function(r){return r.JENIS==='LIMBAH';}).length;
    $('#npKpi').innerHTML=kpiU('Total Non-PO',n0(totT+totP+totL),'L',rows.length+' transaksi')+kpiU('Transfer / Penerimaan',n0(totT+totP),'L',(rows.length-nL)+' transaksi')+kpiU('Pembuangan Limbah',n0(totL),'L',nL+' transaksi');
    $('#npN').textContent=rows.length+' baris'+(ndup?' · '+ndup+' dobel':'');
    $('#npTbl').querySelectorAll('tr[data-np]').forEach(function(tr){tr.onclick=function(){nonpoDetail(F.npView[+tr.dataset.np]);};});
  };
  $('#npQ').oninput=function(){F.npQ=this.value; draw();};
  $('#npJ').onchange=function(){F.npJ=this.value; draw();};
  $('#npSeg').onclick=function(e){ var b=e.target.closest('button[data-npj]'); if(!b) return; $('#npSeg').querySelectorAll('button').forEach(function(x){ x.classList.toggle('on',x===b); x.setAttribute('aria-pressed',String(x===b)); });
    $('#npJ').value=b.dataset.npj; $('#npJ').onchange(); };
  if(typeof FCnpDraftLoad==='function') FCnpDraftLoad();
  runC('apiFuelList',S.token,'NONPO',r0[0],r0[1]).then(function(rows){
    rows.sort(function(a,b){return String(b.TANGGAL).localeCompare(String(a.TANGGAL))||b.SHIFT-a.SHIFT||String(b.CREATED_AT||'').localeCompare(String(a.CREATED_AT||''));});
    F.npRows=rows; draw(); }).catch(fail);
}
function nonpoDetail(r){
  if(!r) return;
  var kv=[['Tanggal',fdate(r.TANGGAL)+' · Shift '+esc(r.SHIFT)],['Jenis',esc(npJenisLabel(r.JENIS))],
    ['Dari → Ke',esc(r.DARI||r.UNIT_SUMBER||'(luar)')+' → '+esc(r.KE||'-')],
    ['Sumber',esc(r.SUMBER||'-')+(r.UNIT_SUMBER?' · '+esc(r.UNIT_SUMBER):'')],
    ['Jalur',esc(r.JALUR||'-')],['Qty',n0(Number(r.QTY)||0)+' L'],['No. BA',esc(r.NO_DOKUMEN||'-')],
    ['Alasan',esc(r.ALASAN||'-')],['Keterangan',esc(r.KETERANGAN||'-')],['Foto',r.FOTO_ADA?'Ada':'-'],
    ['GL Fuel',esc(r.REV_GL||'-')],['Input oleh',esc(r.UPDATED_BY||r.CREATED_BY||'-')]];
  modal('Detail Non-PO','<table class="kv-t">'+kv.map(function(x){return '<tr><td>'+x[0]+'</td><td>'+x[1]+'</td></tr>';}).join('')+'</table>',
    '<button class="btn ghost" data-close>Tutup</button><span class="sp"></span>'+(r.JENIS==='LIMBAH'?'<button class="btn ghost" id="npdP">Print BA</button>':'')+'<button class="btn ghost" id="npdD">Hapus</button><button class="btn" id="npdE">Edit</button>');
  if($('#npdP')) $('#npdP').onclick=function(){ nonpoLimbahPrint(r); };
  $('#npdE').onclick=function(){ closeModal(); nonpoForm(r); };
  $('#npdD').onclick=function(){ closeModal(); delBtn('NONPO',r.ID,pgNonPo)(); };
}
function nonpoLimbahPrint(r){
  var w=window.open('','_blank'); if(!w){ toast('Pop-up diblokir browser. Izinkan pop-up untuk situs ini.',6000); return; }
  w.document.write('<!doctype html><html><body style="font-family:Arial,sans-serif;padding:24px">Menyiapkan BA…</body></html>'); w.document.close();
  var tg=new Date(String(r.TANGGAL)+'T00:00:00'), now=new Date();
  var no=r.NO_DOKUMEN||('01/BA/PPA-FA-LOG/'+['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'][tg.getMonth()]+'/'+tg.getFullYear());
  var qty=n0(Number(r.QTY)||0);
  var qrList=[];
  if(r.CREATED_BY) qrList.push({kunci:'LIMBAH|'+r.ID+'|dibuat',no:no,perihal:'Berita Acara Pembuangan Limbah Biosolar',nama:r.CREATED_BY,jabatan:'Admin Fuel',waktu:r.TANGGAL});
  if(r.REV_GL) qrList.push({kunci:'LIMBAH|'+r.ID+'|gl',no:no,perihal:'Berita Acara Pembuangan Limbah Biosolar',nama:r.REV_GL,jabatan:'GL Fuel',waktu:r.TANGGAL});
  ttdQrs(qrList,68).then(function(qr){ nonpoLimbahRender(r,w,no,qty,qr); }).catch(function(){ nonpoLimbahRender(r,w,no,qty,{}); });
}
function nonpoLimbahRender(r,w,no,qty,qr){ qr=qr||{}; var bw=baWordingCustom('limbah',{hari:BA_HARI[new Date(String(r.TANGGAL)+'T00:00:00').getDay()],tanggal:baTgl(new Date(String(r.TANGGAL)+'T00:00:00')),shift:p2(Number(r.SHIFT)||0),total:qty});
  var tg=new Date(String(r.TANGGAL)+'T00:00:00'), now=new Date();
  var sig=function(role,name,title,qrHtml){ return '<td><div>'+role+',</div><div class="sp">'+(qrHtml||'')+'</div><div class="nm">'+(name?'('+esc(name)+' )':'......................')+'</div><div class="ttl">'+title+'</div></td>'; };
  var body='<table class="meta"><tr><td>Nomor</td><td>: '+esc(no)+'</td></tr><tr><td>Lampiran</td><td>: 1 lembar</td></tr></table>'+
     '<h1>'+esc(bw&&bw.judul?bw.judul:'BERITA ACARA PEMBUANGAN LIMBAH BIOSOLAR')+'</h1>'+(bw&&bw.perihal?'<p style="text-align:center;font-weight:bold">Perihal: '+esc(bw.perihal)+'</p>':'')+
    '<p>'+esc(bw&&bw.intro?bw.intro:'Pada Hari '+BA_HARI[tg.getDay()]+', '+baTgl(tg)+' Shift '+p2(Number(r.SHIFT)||0)+' telah dilakukan pembuangan limbah solar sebanyak '+qty+' liter ke TPS Limbah B3. Limbah solar tersebut merupakan solar kotor tanpa tercampur air dan sludge yang dihasilkan dari kegiatan pembersihan tangki-tangki fuel truck.')+'</p>'+
    '<p>Adapun rincian kegiatan sebagai berikut:</p>'+
    '<table class="dt"><tr><th>NO</th><th>DESKRIPSI</th><th>KEMASAN</th><th>JUMLAH</th><th>QTY (Ltr)</th></tr>'+
    '<tr><td>1</td><td>Solar Kotor</td><td>IBC</td><td>1</td><td>'+qty+'</td></tr>'+
    '<tr><td>2</td><td>Air</td><td>IBC</td><td>0</td><td>0</td></tr></table>'+
     '<p>'+esc(bw&&bw.penutup?bw.penutup:'Demikian Berita Acara ini dibuat dengan sebenar-benarnya.')+'</p>'+
    '<table class="sg"><tr><td></td><td></td><td></td><td class="dt-r">Girimulya, '+baTgl(tg)+'</td></tr><tr>'+
    sig('Diterima Oleh','',bw?bw.job(0,'Petugas TPS B3'):'Petugas TPS B3')+sig('Diperiksa Oleh','',bw?bw.job(1,'Security PPA'):'Security PPA')+sig('Diperiksa Oleh',r.REV_GL||'',bw?bw.job(2,'Group Leader Fuel'):'Group Leader Fuel',qr['LIMBAH|'+r.ID+'|gl'])+sig('Dibuat Oleh',r.CREATED_BY||(S.user&&S.user.name)||'',bw?bw.job(3,'Admin Fuel'):'Admin Fuel',qr['LIMBAH|'+r.ID+'|dibuat'])+
    '</tr><tr><td colspan="4" class="know">Mengetahui,<div class="sp"></div><div class="nm">(Eko Arianto )</div><div class="ttl">Act. Sec. Head SCM-Fuel</div></td></tr></table>';
  var render=function(photos){
    var lamp=photos.length?'<div class="pg"><div class="hd"><img src="'+BA_LH.h+'"></div><div class="bd"><h1>LAMPIRAN</h1>'+photos.map(function(src){return '<img class="lamp-img" src="'+src+'">';}).join('')+'</div><div class="ft"><img src="'+BA_LH.f+'"></div></div>':'';
    w.document.open();
    w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>BA Pembuangan Limbah Biosolar</title><style>'+
      '@page{size:A4 portrait;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0}body{font-family:Calibri,Carlito,"Segoe UI",Arial,sans-serif;font-size:11pt;color:#111;-webkit-print-color-adjust:exact;print-color-adjust:exact}'+
      '.pg{position:relative;width:210mm;height:296.5mm;overflow:hidden;background:#fff;page-break-after:always}.pg:last-child{page-break-after:auto}'+
      '.hd{position:absolute;top:0;left:0;width:210mm;height:37mm;overflow:hidden}.hd img{width:210mm;height:37mm;object-fit:contain;object-position:top center;display:block}'+
      '.ft{position:absolute;bottom:0;left:0;width:210mm;height:31mm;overflow:hidden}.ft img{position:absolute;bottom:0;left:0;width:210mm;height:31mm;object-fit:contain;object-position:bottom center;display:block}'+
      '.bd{position:absolute;top:40mm;left:18mm;right:18mm;bottom:37mm}.nt{position:absolute;bottom:32mm;left:18mm;right:18mm;z-index:3;font-size:7pt;color:#777;display:flex;justify-content:space-between}'+
      'h1{font-size:12pt;text-align:center;margin:14px auto;padding-bottom:3px;border-bottom:1.5px solid #111;display:table}'+
      'p{line-height:1.45;text-align:justify;margin:8px 0}'+
      'table.meta{border-collapse:collapse;font-size:11pt}table.meta td{padding:1px 0;vertical-align:top}table.meta td:first-child{width:24mm;font-weight:bold}'+
      'table.dt{border-collapse:collapse;margin:6px 0;font-size:10pt}table.dt th,table.dt td{border:1px solid #111;padding:0.9mm 2mm;text-align:center}table.dt td:nth-child(2){min-width:38mm}'+
      '.sg{width:100%;border-collapse:collapse;margin-top:3mm}.sg td{text-align:center;width:25%;vertical-align:top;padding:1px 0}.sg .sp{height:13mm}.sg .nm{font-weight:bold;min-height:5mm}.sg .ttl{font-style:italic}.sg .dt-r{text-align:center}.sg .know{padding-top:4mm}'+
      '.lamp-img{display:block;max-width:100%;max-height:82mm;margin:8mm auto;object-fit:contain}'+
      '@media screen{body{background:#7d8590;padding:16px 0}.pg{margin:0 auto 16px;box-shadow:0 2px 12px rgba(0,0,0,.35)}}'+
      '</style></head><body><div class="pg"><div class="hd"><img src="'+BA_LH.h+'"></div><div class="bd">'+body+'</div>'+
      '<div class="nt"><span>'+esc(no)+'</span><span>dicetak '+baTgl(now)+' '+p2(now.getHours())+':'+p2(now.getMinutes())+' · '+esc(S.user&&S.user.name||'')+'</span></div>'+
      '<div class="ft"><img src="'+BA_LH.f+'"></div></div>'+lamp+'</body></html>');
    w.document.close(); baPrintWin(w);
  };
  if(!r.FOTO_ADA||!r.ID){ render([]); return; }
  Promise.all([1,2].map(function(sl){
    return fetch('/api/fuel/NONPO/'+r.ID+'/foto/'+sl,{headers:{authorization:'Bearer '+S.token}})
      .then(function(rr){ if(!rr.ok) return null; return rr.blob(); })
      .then(function(b){ if(!b) return null; return new Promise(function(res){ var fr=new FileReader(); fr.onload=function(){res(fr.result);}; fr.onerror=function(){res(null);}; fr.readAsDataURL(b); }); })
      .catch(function(){ return null; });
  })).then(function(ph){ render(ph.filter(Boolean)); });
}
function nonpoForm(r){
  if(!F.gl){ loading(true,'Memuat…'); runC('apiGlList',S.token).then(function(g){F.gl=g;}).catch(function(){F.gl=[];}).then(function(){ loading(false); nonpoForm(r); }); return; }
  var isNew=!r.ID, npPh={}, qCalc='';
  var jOpts='<option value="">— tanpa jalur —</option>'+FCjalurOpts(FCfieldRecv()?JALUR_RCV:JALUR_ALL, r.JALUR).map(function(p){return '<option value="'+esc(p[0])+'"'+(String(p[0])===String(r.JALUR||'')?' selected':'')+'>'+esc(p[0])+(p[1].indexOf('nonaktif')>=0?' (nonaktif)':'')+'</option>';}).join('');
  modal(r.ID?'EDIT NON-PO':'FORM NON-PO',
    '<div class="tf">'+
    '<div class="tf-sec"><div class="tf-lb">Waktu &amp; jenis</div><div class="tf-g3">'+
      '<div class="field"><label>Tanggal</label><input type="date" id="nD" value="'+esc(r.TANGGAL||fuToday())+'"></div>'+segH('nShift','Shift',[1,2],r.SHIFT||1)+'<div class="field"><label>Jenis transaksi</label><select id="nJenis">'+(r.ID?[]:[['SOLAR','Penerimaan Solar']]).concat([['TRANSFER','Non-PO · Transfer'],['PASOK','Non-PO · Penerimaan / Penyedotan'],['LIMBAH','Non-PO · Pembuangan Limbah Biosolar']]).map(function(x){return '<option value="'+x[0]+'"'+(x[0]===(r.JENIS||'TRANSFER')?' selected':'')+'>'+x[1]+'</option>';}).join('')+'</select></div>'+'</div></div>'+
    '<div class="tf-sec"><div class="tf-lb">Rute</div><div class="tf-route" id="nRoute">'+
      '<div class="field" id="nDariW"><label>Dari</label><select id="nDari">'+optGroups(r.DARI)+'</select></div><div class="tf-arrow" id="nArrow">→</div>'+
      '<div class="field" id="nKeW"><label>Ke (maintank / FT)</label><select id="nKe">'+optGroups(r.KE)+'</select></div></div>'+
      '<div class="mt" id="nSumberW">'+segH('nSumber','Sumber penerimaan',[['BIB','BIB (luar)'],['UNIT','Penyedotan (ember/tank/unit)']],r.SUMBER||'BIB')+'</div>'+
      '<div class="mt hidden" id="nUnitW"><div class="field"><label>Dari / sumber</label><input id="nUnit" placeholder="ember / tank / IBC / unit apa saja…" value="'+esc(fv(r.UNIT_SUMBER))+'"></div>'+(S.mode==='GENERAL'&&S.user&&['ADMIN','SCM','GL'].indexOf(S.user.role)>=0?'<label class="mt"><input type="checkbox" id="nSudahFlow"'+(String(r.KETERANGAN||'').indexOf('[Sudah tercatat di flowmeter')>=0?' checked':'')+'><span>Keluarnya <b>sudah tercatat di flowmeter</b> FT/FS asal — jangan TRANSFER, nanti dobel</span></label>':'')+'</div></div>'+
    '<div class="tf-sec" id="nJalurSec"><div class="tf-lb" id="nJalurLb">Jalur &amp; flowmeter (opsional)</div>'+
      '<div class="tf-g2" id="nJalurW"><div class="field"><label>Jalur</label><select id="nJalur">'+jOpts+'</select></div></div>'+
      '<div class="tf-g3 mt" id="nFlowRow"><div class="field"><label>Flow awal</label><input id="nFA" inputmode="decimal" placeholder="0" value="'+esc(fv(r.FLOW_AWAL))+'"></div>'+
      '<div class="field"><label>Flow akhir</label><input id="nFE" inputmode="decimal" placeholder="0" value="'+esc(fv(r.FLOW_AKHIR))+'"></div>'+
      '<div class="tf-qty" id="nQbox"><small>Qty flow</small><b id="nQ">-</b><span>liter</span></div></div><div id="nFl"></div>'+
      '<div class="tf-g2 mt hidden" id="nQtyRow">'+fldH('nQty','Qty (liter)',r.QTY,{num:1,ph:'isi liter bila tanpa jalur'})+'</div></div>'+
    '<div class="tf-sec hidden" id="nGlSec"><div class="tf-lb">Penandatangan</div><div class="tf-g2"><div class="field"><label>GL Fuel</label><select id="nGl"><option value="">— pilih GL —</option>'+(F.gl||[]).map(function(g){ var n=typeof g==='string'?g:(g.nama||g.name||''); return '<option value="'+esc(n)+'"'+(n===(r.REV_GL||'')?' selected':'')+'>'+esc(n)+'</option>'; }).join('')+'</select></div></div></div>'+
    '<div class="tf-sec"><div class="tf-lb">Dokumen &amp; alasan</div><div class="tf-g3">'+
      fldH('nBA','No. BA (Berita Acara)',r.NO_DOKUMEN,{ph:'wajib untuk PENERIMAAN'})+fldH('nAlasan','Alasan',r.ALASAN,{ph:'wajib, contoh: penerimaan darurat tanpa PO'})+
      fldH('nKet','Keterangan',r.KETERANGAN,{ph:'opsional'})+'</div></div>'+
    '<div class="tf-sec"><div class="tf-lb">Foto (opsional)</div><div class="tf-g2">'+
      [1,2].map(function(sl){ return '<div class="field"><label>Foto '+sl+'</label><div class="u-row">'+
        '<label class="btn ghost sm u-m0 u-ptr">Ambil / pilih<input type="file" accept="image/*" capture="environment" hidden id="nPh'+sl+'"></label>'+
        '<button type="button" class="btn ghost sm hidden" id="nPv'+sl+'">Lihat</button><span class="mu" id="nPs'+sl+'"></span></div></div>'; }).join('')+'</div></div></div>',
    '<button class="btn ghost" data-close>Batal</button>'+(r.ID?'':'<button class="btn ghost" id="nDraft" title="Simpan dulu walau belum lengkap. Draft tidak masuk total &amp; laporan.">Simpan draft</button>')+'<span class="sp"></span><button class="btn" id="nSave">Simpan</button>');
  $('#modalRoot .modal').classList.add('m-lg');   // same width as the other input forms (Transfer, Penerimaan, Fuel Truck); grids fold on small screens
  var jenis=function(){ return $('#nJenis').value; };
  var sumber=function(){ return $('#nSumber').value; };
  var toggle=function(){
    var pasok=jenis()==='PASOK', limbah=jenis()==='LIMBAH';
    $('#nDariW').classList.toggle('hidden',pasok);
    $('#nKeW').classList.toggle('hidden',limbah);
    $('#nArrow').classList.toggle('hidden',limbah);
    $('#nRoute').classList.toggle('np-pasok',pasok||limbah);
    var hidN=fs10Row({DARI:$('#nDari').value,KE:$('#nKe').value}); $('#nFA').type=hidN?'password':'text'; $('#nFE').type=hidN?'password':'text';
    $('#nJalurLb').classList.toggle('hidden',limbah); $('#nJalurW').classList.toggle('hidden',limbah); $('#nFlowRow').classList.toggle('hidden',limbah); $('#nFl').classList.toggle('hidden',limbah||hidN);
    $('#nGlSec').classList.toggle('hidden',!limbah);
    $('#nBA').placeholder=limbah?'kosong = nomor otomatis berurutan':'wajib untuk PENERIMAAN';
    $('#nSumberW').classList.toggle('hidden',!pasok);
    $('#nUnitW').classList.toggle('hidden',!(pasok&&sumber()==='UNIT'));
    if(limbah){ $('#nQtyRow').classList.remove('hidden'); return; }
    var jl=$('#nJalur').value;
    $('#nFlowRow').classList.toggle('hidden',!jl);
    $('#nQtyRow').classList.toggle('hidden',!!jl);
    if(!jl&&$('#nQty').value===''&&qCalc!=='') $('#nQty').value=qCalc;
  };
  var q=function(){ var a=num($('#nFA').value),b=num($('#nFE').value);
    qCalc=(a===''||b==='')?'':b-a;
    $('#nQ').textContent=qCalc===''?'-':n0(qCalc);
    $('#nQbox').classList.toggle('bad',qCalc!==''&&qCalc<=0); };
  ['nFA','nFE'].forEach(function(id){$('#'+id).addEventListener('input',q);});
  q();
  [1,2].forEach(function(sl){
    var inp=$('#nPh'+sl), st=$('#nPs'+sl), pv=$('#nPv'+sl);
    var mark=function(t){ if(st) st.textContent=t; };
    if(r.FOTO_ADA){ mark('Sudah ada foto'); pv.classList.remove('hidden'); }
    inp.onchange=function(){ var f=inp.files&&inp.files[0]; if(!f) return; inp.value='';
      mark('Memproses…');
      FCphotoCompress(f).then(function(b64){ npPh[sl]=b64; mark('Siap diunggah ('+Math.round(b64.length*0.75/1024)+' KB)'); pv.classList.remove('hidden'); })
        .catch(function(e){ mark('⚠ '+e.message); }); };
    pv.onclick=function(){ var pend=npPh[sl]; if(pend) return FCftPhotoShow('data:image/jpeg;base64,'+pend);
      var fotoUrl=r.ID?'/api/fuel/NONPO/'+r.ID+'/foto/'+sl:(r._DRAFT_ID?'/api/recv-draft/'+r._DRAFT_ID+'/foto/'+sl:'');
      if(fotoUrl) fetch(fotoUrl,{headers:{authorization:'Bearer '+S.token}}).then(function(rr){ if(!rr.ok) throw new Error('Foto tidak bisa dimuat'); return rr.blob(); }).then(function(b){ FCftPhotoShow(URL.createObjectURL(b)); }).catch(function(e){ toast(e.message); }); };
  });
  var fl=flowLink({box:$('#nFl'),st:$('#nFA'),jl:function(){return $('#nJalur').value;},d:function(){return $('#nD').value;},sh:function(){return $('#nShift').value;},id:r.ID||'',isNew:isNew,rev:r});
  $('#nJalur').addEventListener('input',function(){ fl.load(); toggle(); });
  $('#nD').addEventListener('change',fl.load);
  $('#nShift').addEventListener('input',function(){ setTimeout(fl.load,0); });
  $('#nJenis').addEventListener('change',function(){ if(this.value==='SOLAR'){ recvForm({TANGGAL:$('#nD').value||fuToday(),SHIFT:$('#nShift').value||1,VISUAL:'BERSIH'}); return; } toggle(); });
  $('#nJenis').addEventListener('input',function(){ if(this.value!=='SOLAR') toggle(); });
  $('#nSumber').addEventListener('input',toggle); $('#nDari').addEventListener('change',toggle); $('#nKe').addEventListener('change',toggle);
  toggle();
  if($('#nDraft')) $('#nDraft').onclick=function(){
    var rec={TANGGAL:$('#nD').value,SHIFT:$('#nShift').value,JENIS:jenis(),DARI:$('#nDari').value,KE:$('#nKe').value,
      JALUR:$('#nJalur').value,FLOW_AWAL:$('#nFA').value,FLOW_AKHIR:$('#nFE').value,QTY:$('#nQty').value,
      NO_DOKUMEN:$('#nBA').value.trim(),SUMBER:sumber(),UNIT_SUMBER:$('#nUnit').value.trim(),SUDAH_FLOWMETER:($('#nSudahFlow')&&$('#nSudahFlow').checked)?1:'',ALASAN:$('#nAlasan').value.trim(),KETERANGAN:$('#nKet').value.trim(),REV_GL:$('#nGl').value};
    Object.assign(rec,fl.get()); if(rec.JENIS==='LIMBAH') rec.REV_GL=$('#nGl').value;
    FCnpDraftSave(r,rec,this,npPh);
  };
  $('#nSave').onclick=function(){
    var rec={ID:r.ID||'',TANGGAL:$('#nD').value,SHIFT:$('#nShift').value,JENIS:jenis(),DARI:$('#nDari').value,KE:$('#nKe').value,
      JALUR:$('#nJalur').value,FLOW_AWAL:$('#nFA').value,FLOW_AKHIR:$('#nFE').value,QTY:$('#nQty').value,
      NO_DOKUMEN:$('#nBA').value.trim(),SUMBER:sumber(),UNIT_SUMBER:$('#nUnit').value.trim(),SUDAH_FLOWMETER:($('#nSudahFlow')&&$('#nSudahFlow').checked)?1:'',ALASAN:$('#nAlasan').value.trim(),KETERANGAN:$('#nKet').value.trim()};
    if(!rec.TANGGAL){toast('Tanggal wajib diisi');$('#nD').focus();return;}
    // aturan sama backend nonpo: jalur diisi -> flow awal+akhir wajib, qty dihitung server;
    // tanpa jalur -> qty manual wajib > 0 (boleh, tidak wajib jalur)
    if(rec.JENIS!=='PASOK'&&!rec.DARI){toast('Pilih Dari (FS / FT)');$('#nDari').focus();return;}
    if(rec.JENIS!=='LIMBAH'&&!rec.KE){toast('Pilih storage tujuan (Ke)');$('#nKe').focus();return;}
    if(rec.JENIS==='LIMBAH'){ rec.KE=''; rec.JALUR=''; rec.FLOW_AWAL=''; rec.FLOW_AKHIR=''; rec.SUMBER=''; rec.UNIT_SUMBER=''; rec.REV_GL=$('#nGl').value;
      if(!rec.REV_GL){toast('Pilih GL Fuel dulu');$('#nGl').focus();return;}
      if(num(rec.QTY)===''||num(rec.QTY)<=0){toast('Isi liter limbah (lebih dari 0)');$('#nQty').focus();return;} }
    if(rec.JENIS==='TRANSFER'&&rec.DARI===rec.KE){toast('Dari dan Ke tidak boleh sama');return;}
    if(rec.JENIS==='PASOK'){ rec.DARI='';
      if(!rec.NO_DOKUMEN){toast('No. BA wajib diisi untuk PENERIMAAN');$('#nBA').focus();return;}
      if(rec.SUMBER==='UNIT'&&!rec.UNIT_SUMBER){toast('Isi dari/sumbernya (ember, tank, IBC, atau unit apa saja)');$('#nUnit').focus();return;}
      if(rec.SUMBER!=='UNIT') rec.UNIT_SUMBER='';
    } else { rec.SUMBER=''; rec.UNIT_SUMBER=''; }
    if(rec.JENIS!=='LIMBAH'&&!rec.ALASAN){toast('Alasan wajib diisi');$('#nAlasan').focus();return;}
    if(rec.JENIS==='LIMBAH'){}
    else if(rec.JALUR){ rec.QTY='';
      if(num(rec.FLOW_AWAL)===''){toast('Flow awal wajib bila jalur diisi');$('#nFA').focus();return;}
      if(num(rec.FLOW_AKHIR)===''){toast('Flow akhir wajib bila jalur diisi');$('#nFE').focus();return;}
      if(num(rec.FLOW_AKHIR)<num(rec.FLOW_AWAL)){toast('Flow akhir lebih kecil dari awal');$('#nFE').focus();return;}
      if(num(rec.FLOW_AKHIR)===num(rec.FLOW_AWAL)){toast('Qty flow harus lebih dari 0 (flow akhir sama dengan flow awal)');$('#nFE').focus();return;}
      if(!fs10Row(rec)&&fl.editing()){toast('Selesaikan revisi flow awal dulu');return;}
      if(!fs10Row(rec)&&fl.blocked()){toast('Flow awal beda dengan flow akhir sebelumnya. Klik Revisi flow awal',4000);return;}
      Object.assign(rec,fl.get());
    } else { rec.FLOW_AWAL=''; rec.FLOW_AKHIR='';
      if(num(rec.QTY)===''||num(rec.QTY)<=0){toast('Qty manual wajib diisi (lebih dari 0) bila tanpa jalur');$('#nQty').focus();return;} }
    if(r._DRAFT_ID) rec.DRAFT_ID=r._DRAFT_ID;   // server menghapus draft ini + memindahkan fotonya setelah tersimpan final
    loading(true,'Menyimpan Non-PO…');
    run('apiFuelSave',S.token,'NONPO',rec).then(function(sv){ var s0=sv&&sv[0];
      var done=function(){ loading(false); closeModal(); toast('Non-PO tersimpan, rekap masuk tab NON-PO'); if(S.page==='fu-recv') pgRecv(); else pgNonPo(); };
      var jobs=[];
      if(s0&&s0.ID){ [1,2].forEach(function(sl){ var b=npPh[sl]; if(!b) return;
        jobs.push(fetch('/api/fuel/NONPO/'+s0.ID+'/foto/'+sl,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+S.token},body:JSON.stringify({image:b})}).then(function(rr){ if(!rr.ok) return rr.json().catch(function(){return {};}).then(function(j){ throw new Error(j.error||('HTTP '+rr.status)); }); })); }); }
      if(!jobs.length) return done();
      Promise.all(jobs).then(done,function(e){ loading(false); closeModal(); toast('Non-PO tersimpan, tetapi foto gagal diunggah: '+e.message+' (buka lagi untuk mengulang)',8000); if(S.page==='fu-recv') pgRecv(); else pgNonPo(); });
    }).catch(function(e){ loading(false); toast('⚠ '+e.message,5000); });
  };
}
/* ---- flow awal = flow akhir terakhir di jalur yang sama; beda = wajib revisi (alasan + GL) ---- */
function flowLink(o){
  var st={last:null,rev:o.rev&&o.rev.REV_ALASAN?{prev:o.rev.FLOW_PREV,alasan:o.rev.REV_ALASAN,gl:o.rev.REV_GL}:null,seq:0,edit:false}, el=o.box, inp=o.st;
  var glOpt=function(v){ return '<option value="">— pilih GL —</option>'+(F.gl||[]).map(function(g){return '<option value="'+esc(g.nama)+'"'+(g.nama===v?' selected':'')+'>'+esc(g.nama)+(g.jabatan?' · '+esc(g.jabatan):'')+'</option>';}).join(''); };
  var lock=function(on){ inp.readOnly=on; inp.classList.toggle('auto',on); inp.title=on?'Otomatis dari flow akhir sebelumnya di jalur ini':''; };
  var draw=function(){ var L=st.last;
    if(st.edit){ el.className='fl-info edit';
      el.innerHTML='<div class="fl-h">REVISI FLOW AWAL <span>flow akhir sebelumnya '+(L?n0(L.end):'-')+'</span></div><div class="tf-g3">'+
        fldH('flV','Flow awal (revisi)',st.rev?num(inp.value):'',{num:1,ph:L?String(L.end):'0'})+fldH('flA','Alasan perubahan',st.rev?st.rev.alasan:'',{ph:'ketik alasan'})+
        '<div class="field"><label for="flG">Diketahui GL</label><select id="flG">'+glOpt(st.rev?st.rev.gl:'')+'</select></div></div>'+
        '<div class="fl-b"><button type="button" class="btn ghost sm" id="flC">Batal</button><button type="button" class="btn sm" id="flS">Simpan revisi</button></div>';
      $('#flC').onclick=function(){ st.edit=false; draw(); };
      $('#flS').onclick=function(){ var v=num($('#flV').value), a=$('#flA').value.trim(), g=$('#flG').value;
        if(v===''){ toast('Isi flow awal revisi'); return; } if(!a){ toast('Isi alasan perubahan'); return; } if(!g){ toast('Pilih GL yang mengetahui'); return; }
        st.rev={prev:L?L.end:'',alasan:a,gl:g}; inp.value=v; st.edit=false; draw(); inp.dispatchEvent(new Event('input',{bubbles:true})); };
      return; }
    if(!L){ lock(false); if(st.autoV!=null&&String(inp.value)===String(st.autoV)){ inp.value=''; st.autoV=null; inp.dispatchEvent(new Event('input',{bubbles:true})); } el.className='fl-info'; el.innerHTML=o.jl()?'<span class="mu">Belum ada flow sebelumnya di '+esc(o.jl())+', isi flow awal manual</span>':''; return; }
    lock(true);
    if(st.rev){ el.className='fl-info rev'; el.innerHTML='<span class="bq warn">DIREVISI</span> <span>flow akhir sebelumnya <b>'+n0(st.rev.prev)+'</b> → flow awal <b>'+n0(num(inp.value))+'</b> · '+esc(st.rev.alasan)+' · diketahui <b>'+esc(st.rev.gl)+'</b></span><button type="button" class="lnk" id="flE">ubah</button><button type="button" class="lnk" id="flX">batalkan</button>';
      $('#flE').onclick=function(){ st.edit=true; draw(); }; $('#flX').onclick=function(){ st.rev=null; inp.value=L.end; draw(); inp.dispatchEvent(new Event('input',{bubbles:true})); }; return; }
    if(o.isNew||inp.value===''){ inp.value=L.end; st.autoV=L.end; }
    var ok=num(inp.value)===L.end;
    el.className='fl-info'+(ok?'':' bad');
    el.innerHTML=(ok?'<span class="bq ok">SESUAI</span>':'<span class="bq bad">TIDAK SAMA</span>')+' <span>flow akhir sebelumnya <b>'+n0(L.end)+'</b> · '+fdate(L.tanggal)+' S'+esc(L.shift)+' · '+esc(L.ref)+'</span><button type="button" class="lnk" id="flE">Revisi flow awal</button>';
    $('#flE').onclick=function(){ if(!F.gl){ runC('apiGlList',S.token).then(function(g){F.gl=g; st.edit=true; draw();}); return; } st.edit=true; draw(); };
    inp.dispatchEvent(new Event('input',{bubbles:true})); };
  var load=function(){ var j=o.jl(), d=o.d(), q=++st.seq; if(!j){ st.last=null; draw(); return; }
    el.className='fl-info'; el.innerHTML='<span class="mu">Cek flow akhir sebelumnya…</span>';
    runC('apiJalurLast',S.token,j,d,o.sh(),o.id||'').then(function(L){ if(q!==st.seq) return; st.last=L; if(st.rev&&L&&st.rev.prev!==L.end&&o.isNew) st.rev=null; draw(); }).catch(function(){ if(q!==st.seq) return; st.last=null; draw(); }); };
  load();
  return {load:load,
    blocked:function(){ return !!st.last&&!st.rev&&num(inp.value)!==st.last.end; },
    editing:function(){ return st.edit; },
    get:function(){ return {FLOW_PREV:st.last?st.last.end:'',REV_ALASAN:st.rev?st.rev.alasan:'',REV_GL:st.rev?st.rev.gl:''}; }};
}
function jalurN(v){ var m=String(v==null?'':v).match(/(\d+)/); return m?'Jalur '+(+m[1]):String(v||'').trim(); }
/* ================== JALUR REPORT: qty & deviasi per jalur flowmeter (transfer 1–7, bongkar 5–7) ================== */
function jalRows(pen,trf,J,npo){ // gabung bongkaran + transfer + non-PO di 1 jalur, urut waktu, hitung loncat flow
  var tx=[];
  (pen||[]).forEach(function(r){ if(J&&jalurN(r.JALUR)!==J) return; var c=recvCalc(r), q=r.QTY_FLOW!==''&&r.QTY_FLOW!=null?Number(r.QTY_FLOW):(c.qty==null?(r.START_FLOW===''||r.END_FLOW===''?'':r.END_FLOW-r.START_FLOW):c.qty),
    d=r.DEV_ACT!==''&&r.DEV_ACT!=null?Number(r.DEV_ACT):(c.devAct==null?'':Math.round(c.devAct)); tx.push({k:'R',r:r,j:jalurN(r.JALUR),d:r.TANGGAL,sh:+r.SHIFT||0,q:q===''?'':Number(q),dev:d===''||d==null?'':Number(d),jam:r.JAM_START||'',gl:r.APPROVAL_GL||''}); });
  (trf||[]).forEach(function(r){ if(J&&jalurN(r.JALUR)!==J) return; var q=(r.START_FLOW===''||r.END_FLOW===''||r.START_FLOW==null||r.END_FLOW==null)&&(r.QTY===''||r.QTY==null)?'':trfQty(r), d=trfDev(r);
    tx.push({k:'T',r:r,j:jalurN(r.JALUR),d:r.TANGGAL,sh:+r.SHIFT||0,q:q===''?'':Number(q),dev:d===''||d==null?'':Number(d),jam:'',gl:r.APPROVAL_GL||''}); });
  (npo||[]).forEach(function(r){ if(J&&jalurN(r.JALUR)!==J) return; var q=r.FLOW_AWAL===''||r.FLOW_AWAL==null||r.FLOW_AKHIR===''||r.FLOW_AKHIR==null?(r.QTY===''||r.QTY==null?'':Number(r.QTY)):Number(r.FLOW_AKHIR)-Number(r.FLOW_AWAL);
    tx.push({k:'N',r:r,j:jalurN(r.JALUR),d:r.TANGGAL,sh:+r.SHIFT||0,q:q===''?'':Number(q),dev:'',jam:'',gl:''}); });   // Non-PO tanpa sounding: deviasi kosong, tidak dihitung
  tx.sort(function(a,b){ return a.j.localeCompare(b.j)||a.d.localeCompare(b.d)||a.sh-b.sh||((Number(a.r.START_FLOW)||0)-(Number(b.r.START_FLOW)||0)); });
  var pe={}; tx.forEach(function(t){ var r=t.r, s=r.START_FLOW!==undefined&&r.START_FLOW!==null?r.START_FLOW:r.FLOW_AWAL, e=r.END_FLOW!==undefined&&r.END_FLOW!==null?r.END_FLOW:r.FLOW_AKHIR, p0=pe[t.j]!=null?pe[t.j]:(r.FLOW_PREV!==''&&r.FLOW_PREV!=null?Number(r.FLOW_PREV):null);
    t.jump=(s===''||s==null||p0==null)?null:Number(s)-p0; t.rev=r.REV_ALASAN?{a:r.REV_ALASAN,g:r.REV_GL}:null; if(e!==''&&e!=null) pe[t.j]=Number(e); });
  return tx; }
/* % deviation per day for each shift with the ±limit band; vals: [{name,cls,vals:[number|null]}], values are fractions (0.003 = 0,30%) */
function svgDevLine(labels,series,lim){
  var n=labels.length, step=Math.max(22,Math.min(48,640/Math.max(n,1))), W=56+n*step, H=170, top=12, mx=lim*1.6;
  series.forEach(function(s){ s.vals.forEach(function(v){ if(v!=null&&isFinite(v)&&Math.abs(v)>mx) mx=Math.abs(v); }); });
  mx=Math.ceil(mx*1000)/1000;
  var y=function(v){ return top+H/2-(v/mx)*(H/2); }, x=function(i){ return 50+i*step+step/2; }, o='', pc=function(v){ return (v*100).toFixed(2).replace('.',',')+'%'; };
  [-mx,-lim,0,lim,mx].forEach(function(gv){ var gy=y(gv).toFixed(1), l=gv===lim||gv===-lim;
    o+='<line class="'+(l?'ch-lbad':'ch-grid')+'" x1="46" x2="'+W+'" y1="'+gy+'" y2="'+gy+'"'+(l?' stroke-dasharray="4 3" stroke-width="1.2"':'')+'/><text class="ch-ax" x="42" y="'+(+gy+3)+'" text-anchor="end" font-size="9">'+pc(gv)+'</text>'; });
  series.forEach(function(s){ var seg=[], flush=function(){ if(seg.length>1) o+='<polyline class="'+s.cls+'" points="'+seg.join(' ')+'" fill="none" stroke-width="2" stroke-linejoin="round"/>'; seg=[]; };
    s.vals.forEach(function(v,i){ if(v==null||!isFinite(v)){ flush(); return; } seg.push(x(i).toFixed(1)+','+y(v).toFixed(1)); }); flush();
    s.vals.forEach(function(v,i){ if(v==null||!isFinite(v)) return; var bad=Math.abs(v)>lim;
      o+='<circle class="ch-dot '+(bad?'ch-lbad':s.cls)+'" cx="'+x(i).toFixed(1)+'" cy="'+y(v).toFixed(1)+'" r="'+(bad?4:3)+'" stroke-width="2"><title>'+esc(s.name)+' · '+esc(labels[i])+': '+pc(v)+'</title></circle>'; }); });
  labels.forEach(function(l,i){ o+='<text class="ch-ax" x="'+x(i).toFixed(1)+'" y="'+(top+H+14)+'" text-anchor="middle" font-size="9">'+esc(l)+'</text>'; });
  return '<svg viewBox="0 0 '+W+' '+(H+top+22)+'" class="bars" preserveAspectRatio="xMinYMin meet">'+o+'</svg>'; }
/* Transfer FS10 (30 Des 2026): menu sendiri di bawah Transfer Stock, khusus transfer masuk
   maintank FS11-FS15 ke FS10 (Jalur 4). Bukan penerimaan PO; pengeluaran FS10 tidak ditampilkan.
   Kolom persis kata nanas: Tanggal | Shift | Dari | Ke | Jalur | qty penerimaan. Flow tidak ditampilkan. */
function pgTrfFs10(){
  var rg=F.trfFs10Rng||[fuMonth()+'-01',fuToday()];
  $('#page').innerHTML=pageH('Transfer FS10','Transfer masuk maintank FS11–FS15 ke FS10','')+
    uiFilter({aria:'Filter transfer FS10',cls:'rp-fb',fields:[uiFld('Dari','<input type="date" id="fs10A" value="'+rg[0]+'">'),uiFld('Sampai','<input type="date" id="fs10B" value="'+rg[1]+'">')]})+
    '<div id="fs10Kpi"></div><div class="card tc"><h3><span>Transfer masuk FS10 · '+fdate(rg[0])+' – '+fdate(rg[1])+'</span><span class="tools"></span></h3>'+
    '<div class="tbl-wrap u-hnone" id="fs10Tbl"><div class="empty">Memuat…</div></div></div>';
  var ch=function(){ var a=$('#fs10A').value,b=$('#fs10B').value||a; if(!a) return; if(b<a) b=a; F.trfFs10Rng=[a,b]; pgTrfFs10(); };
  $('#fs10A').onchange=ch; $('#fs10B').onchange=ch;
  runC('apiFuelList',S.token,'TRANSFER',rg[0],rg[1]).then(function(rows){ if(S.page!=='fu-trf-fs10') return;
    var tx=(rows||[]).filter(function(r){ return String(r.KE||'').trim().toUpperCase()==='FS10'&&/^FS1[1-5]$/.test(String(r.DARI||'').trim().toUpperCase()); })
      .sort(function(a,b){ return String(a.TANGGAL).localeCompare(String(b.TANGGAL))||(+a.SHIFT||0)-(+b.SHIFT||0)||(+a.PENGISIAN||0)-(+b.PENGISIAN||0)||String(a.CREATED_AT||'').localeCompare(String(b.CREATED_AT||'')); });
    var tot=0,dari={};
    tx.forEach(function(r){ tot+=trfQty(r)||0; dari[r.DARI]=(dari[r.DARI]||0)+1; });
    var dariTxt=Object.keys(dari).sort().map(function(k){return k+' '+dari[k]+'×';}).join(' · ')||'FS11–FS15';
    $('#fs10Kpi').innerHTML='<div class="kpis k3">'+
      kpiU('Total transfer masuk FS10',n0(tot),'L','rentang '+sdate(rg[0])+' – '+sdate(rg[1]))+
      kpiU('Jumlah transfer',String(tx.length),'','transfer masuk saja')+
      kpiU('Dari maintank',String(Object.keys(dari).length),'',dariTxt)+'</div>';
    var mon=tx.slice(-300);
    $('#fs10Tbl').innerHTML='<table class="dense"><thead><tr><th>Tanggal</th><th>Shift</th><th>Dari</th><th>Ke</th><th>Jalur</th><th class="r">qty penerimaan</th></tr></thead><tbody>'+
      (mon.map(function(r){ return '<tr><td>'+fdate(r.TANGGAL)+'</td><td class="c">'+(r.SHIFT||'-')+'</td><td><b>'+esc(r.DARI||'-')+'</b></td><td>FS10</td><td>'+esc(r.JALUR||'-')+'</td>'+
        '<td class="r num"><b>'+n0(trfQty(r))+'</b></td></tr>'; }).join('')||
        '<tr><td colspan="6" class="empty">Belum ada transfer masuk FS11–FS15 ke FS10 di rentang ini</td></tr>')+
      '</tbody></table>'+(tx.length>mon.length?'<div class="mu u-plain u-fs12">Menampilkan '+mon.length+' terakhir dari '+tx.length+'</div>':'');
  }).catch(fail);
}
function pgJalur(){
  var J=F.jlSel||FCjalurDefault(), rg=F.jlRng||[fuMonth()+'-01',fuToday()];
  /* phase 3: same controls (jlSeg, jlA, jlB) in the filter bar; 4 KPI; a % deviasi chart; the same table */
  $('#page').innerHTML=pageH('Jalur','','')+
    uiFilter({aria:'Filter jalur',cls:'rp-fb',
      fields:[uiFld('Dari','<input type="date" id="jlA" value="'+rg[0]+'">'),uiFld('Sampai','<input type="date" id="jlB" value="'+rg[1]+'">')],
      }) +
    '<div id="jlCards"></div><div id="jlMon"></div><div id="jlKpi"></div><div id="jlChart"></div><div class="card tc jl-c'+tcCls('jl')+'"><h3><span>'+esc(J)+' · '+fdate(rg[0])+' – '+fdate(rg[1])+'</span><span class="tools"><span class="mu u-plain u-fs12">klik baris untuk rincian</span>'+tcBtn('jl')+'</span></h3><div class="tbl-wrap u-hnone" id="jlTbl"><div class="empty">Memuat…</div></div></div>';
  var ch=function(){ var a=$('#jlA').value,b=$('#jlB').value||a; if(!a) return; if(b<a) b=a; F.jlRng=[a,b]; pgJalur(); };
  $('#jlA').onchange=ch; $('#jlB').onchange=ch;
  Promise.all([runC('apiFuelList',S.token,'PENERIMAAN',rg[0],rg[1]),runC('apiFuelList',S.token,'TRANSFER',rg[0],rg[1]),runC('apiFuelList',S.token,'NONPO',rg[0],rg[1])]).then(function(x){ if(S.page!=='fu-jalur') return;
    var tx=jalRows(x[0],x[1],J,x[2]);
    var G={}, keys=[];
    tx.forEach(function(t){ var k=t.d+'|'+t.sh; if(!G[k]){ G[k]={d:t.d,sh:t.sh,n:0,nR:0,nT:0,nN:0,q:0,dev:0,qd:0,nd:0,red:0,jmp:0,L:[]}; keys.push(k); } var g=G[k];
      g.n++; g['n'+t.k]++; g.q+=t.q||0; if(t.jump) g.jmp++; if(t.dev!==''){ g.dev+=t.dev; g.qd+=t.q||0; g.nd++; if(t.q&&Math.abs(t.dev/t.q)>DEV_LIM) g.red++; } g.L.push(t); });
    var T={n:0,nR:0,nT:0,nN:0,q:0,dev:0,qd:0,nd:0,red:0,jmp:0}; keys.forEach(function(k){ var g=G[k]; Object.keys(T).forEach(function(f){T[f]+=g[f];}); });
    var pc=function(dv,qd){ if(!qd) return '<span class="mu">-</span>'; var p=dv/qd; return '<span class="'+(Math.abs(p)>DEV_LIM?'neg':'')+'">'+fpct(p)+'</span>'; };
    var pBad=T.qd&&Math.abs(T.dev/T.qd)>DEV_LIM;
    $('#jlKpi').innerHTML='<div class="kpis k4">'+
      kpiU('Total qty lewat '+esc(J),n0(T.q),'L',keys.length?'rentang '+sdate(rg[0])+' – '+sdate(rg[1]):'belum ada flow')+
      kpiU('Jumlah flow',String(T.n),'',T.nT+' transfer · '+T.nR+' bongkar'+(T.nN?' · '+T.nN+' non-PO':''))+
      kpiU('% deviasi',T.qd?fpct(T.dev/T.qd):'-','','deviasi total '+(T.nd?dev(Math.round(T.dev))+' L':'-')+' · batas 0,30%',pBad?'bad':'')+
      kpiU('Flow &gt; 0,30%',String(T.red),'',(T.jmp?'<span class="t-bad">loncat flow '+T.jmp+'</span>':'loncat flow 0'),T.red||T.jmp?'bad':'')+'</div>';
    /* chart: the same day x shift rows as the table, one line per shift */
    var days=[], dIdx={}; keys.forEach(function(k){ var g=G[k]; if(dIdx[g.d]==null){ dIdx[g.d]=days.length; days.push(g.d); } });
    var shs=[]; keys.forEach(function(k){ var s=G[k].sh||0; if(shs.indexOf(s)<0) shs.push(s); }); shs.sort();
    var ser=shs.map(function(s,i){ var v=days.map(function(){return null;}); keys.forEach(function(k){ var g=G[k]; if((g.sh||0)===s&&g.qd) v[dIdx[g.d]]=g.dev/g.qd; });
      return {name:'Shift '+(s||'-'),cls:i?'ch-l2':'ch-l1',lg:i?'ch-s2':'ch-s1',vals:v}; });
    var hasPts=ser.some(function(s){ return s.vals.some(function(v){return v!=null;}); });
    $('#jlChart').innerHTML=uiCC('% deviasi per hari','per shift · garis putus = batas ±0,30%',hasPts?chLegend(ser.map(function(s){return {name:s.name,cls:s.lg};})):'',
      hasPts?svgDevLine(days.map(function(d){return String(+d.slice(8,10));}),ser,DEV_LIM):uiEmpty('Belum ada flow dengan deviasi','Tidak ada flow bongkar/transfer bersounding lewat '+esc(J)+' pada rentang ini.'));
    /* kartu jalur 1 2 / 3 5 / 6 7 + Jalur 4 aman; klik kartu = pilih jalur. Bawahnya monitoring flow berurut jalur terpilih. */
    var stJ={}; jalRows(x[0],x[1],null,x[2]).forEach(function(t){ var s=stJ[t.j]||(stJ[t.j]={n:0,q:0,jmp:0,red:0}); s.n++; s.q+=t.q||0; if(t.jump) s.jmp++; if(t.dev!==''&&t.q&&Math.abs(t.dev/t.q)>DEV_LIM) s.red++; });
    var cardJ=function(j){ var s=stJ[j]||{n:0,q:0,jmp:0,red:0}, no=j.replace('Jalur ','');
      return '<button type="button" class="jl-card'+(j===J?' on':'')+'" data-v="'+esc(j)+'"><span class="jl-no">'+esc(no)+'</span><span class="jl-meta"><b>'+esc(j)+FCjalurTag(j)+'</b><small>'+(no<='3'?'Transfer':'Penerimaan')+'</small><span>'+n0(s.q)+' L · '+s.n+' flow</span>'+
        (s.jmp?'<span class="chip bad">loncat flow '+s.jmp+'</span>':s.n?'<span class="chip ok">flow berurut</span>':'<span class="chip mute">kosong</span>')+
        (s.red?' <span class="chip bad" title="flow di atas 0,30%">'+s.red+'</span>':'')+'</span></button>'; };
    var s4=stJ['Jalur 4'];
    $('#jlCards').innerHTML='<div class="jl-cards">'+['Jalur 1','Jalur 2','Jalur 3','Jalur 5','Jalur 6','Jalur 7'].map(cardJ).join('')+'</div>'+
      '<div class="jl4'+(s4&&s4.n?' has':'')+'">Jalur 4 · '+(s4&&s4.n?n0(s4.q)+' L · '+s4.n+' flow':'Aman')+'</div>';
    $('#jlCards').onclick=function(e){ var b=e.target.closest('button[data-v]'); if(!b) return; F.jlSel=b.dataset.v; pgJalur(); };
    var mon=tx.slice(-300);
    $('#jlMon').innerHTML='<div class="card tc"><h3><span>Monitoring Jalur · '+esc(J)+'</span><span class="tools"><span class="mu u-plain u-fs12">flow berurut, loncat ditandai merah'+(tx.length>mon.length?' · '+mon.length+' terakhir dari '+tx.length:'')+'</span></span></h3>'+
      '<div class="tbl-wrap u-h340"><table class="dense"><thead><tr><th>Tanggal</th><th>Shift</th><th>Jenis</th><th>Rincian</th><th class="r">Flow awal</th><th class="c">Loncat</th><th class="r">Flow akhir</th><th class="r">Qty (L)</th></tr></thead><tbody>'+
      (mon.map(function(t){ var r=t.r, sf=r.START_FLOW!==undefined&&r.START_FLOW!==null?r.START_FLOW:r.FLOW_AWAL, ef=r.END_FLOW!==undefined&&r.END_FLOW!==null?r.END_FLOW:r.FLOW_AKHIR,
          nm=t.k==='R'?(r.NO_LAMBUNG||r.NOPOL||'-'):esc(r.DARI||'-')+' → '+esc(r.KE||'-');
        return '<tr'+(t.jump?' class="jl-bad"':'')+'><td>'+fdate(t.d)+'</td><td class="c">'+(t.sh||'-')+'</td><td class="c"><span class="bq '+(t.k==='R'?'ok':t.k==='N'?'warn':'')+'">'+(t.k==='R'?'BONGKAR':t.k==='N'?'NON-PO':'TRANSFER')+'</span></td><td>'+(t.k==='R'?esc(nm):nm)+'</td>'+
          '<td class="r num">'+flowTampil(r,sf)+'</td><td class="c">'+(fs10Row(r)||t.jump==null?'<span class="mu">-</span>':t.jump===0?'<span class="bq ok">✓</span>':'<span class="bq bad">'+(t.jump>0?'+':'')+n0(t.jump)+'</span>')+'</td>'+
          '<td class="r num">'+flowTampil(r,ef)+'</td><td class="r num"><b>'+(t.q===''?'-':n0(t.q))+'</b></td></tr>'; }).join('')||'<tr><td colspan="8" class="empty">Belum ada flow lewat '+esc(J)+' di rentang ini</td></tr>')+
      '</tbody></table></div></div>';
    var lastD=keys.length?G[keys[keys.length-1]].d:'', idleTxt='';
    tx.forEach(function(t){ if(t.d>lastD) lastD=t.d; });
    if(!keys.length) idleTxt=' · <span class="chip mute">tidak ada flow pada rentang ini</span>';
    else if(lastD<fuKeyAddC(rg[1],-1)) idleTxt=' · <span class="chip mute">tidak dipakai sejak '+sdate(fuKeyAddC(lastD,1))+'</span>';
    var mt=$('#jlMeta'); if(mt) mt.innerHTML='';
    $('#jlTbl').innerHTML='<table class="dense jl-t"><thead><tr><th>Tanggal</th><th>Shift</th><th>Jumlah flow</th><th>Total qty (L)</th><th>Deviasi total (L)</th><th>% deviasi</th><th class="opt">Rata-rata deviasi / flow</th><th>Flow > 0,30%</th><th>Loncat flow</th></tr></thead><tbody>'+
      (keys.map(function(k){ var g=G[k]; var pc2=[]; if(g.nT) pc2.push(g.nT+'T'); if(g.nR) pc2.push(g.nR+'B'); if(g.nN) pc2.push(g.nN+'N'); return '<tr data-k="'+esc(k)+'" class="clk"><td>'+fdate(g.d)+'</td><td class="c">'+(g.sh||'-')+'</td><td class="c"><b>'+g.n+'</b>'+(pc2.length>1?' <small class="mu">('+pc2.join(' · ')+')</small>':'')+'</td><td class="r num"><b>'+n0(g.q)+'</b></td><td class="r">'+(g.nd?fdev(Math.round(g.dev)):'<span class="mu">-</span>')+'</td><td class="c">'+pc(g.dev,g.qd)+'</td>'+
        '<td class="r opt">'+(g.nd?fdev(Math.round(g.dev/g.nd)):'<span class="mu">-</span>')+'</td><td class="c">'+(g.red?'<span class="bq bad">'+g.red+'</span>':'<span class="mu">0</span>')+'</td><td class="c">'+(g.jmp?'<span class="bq warn">'+g.jmp+'</span>':'<span class="mu">0</span>')+'</td></tr>'; }).join('')||'<tr><td colspan="9" class="empty">Belum ada flow lewat '+esc(J)+' di rentang ini</td></tr>')+
      '</tbody><tfoot><tr><td colspan="2">TOTAL</td><td class="c">'+T.n+'</td><td class="r num">'+n0(T.q)+'</td><td class="r">'+(T.nd?dev(Math.round(T.dev)):'-')+'</td><td class="c">'+pc(T.dev,T.qd)+'</td><td class="r opt">'+(T.nd?dev(Math.round(T.dev/T.nd)):'-')+'</td><td class="c">'+T.red+'</td><td class="c">'+T.jmp+'</td></tr></tfoot></table>';
    $('#jlTbl').querySelectorAll('tr[data-k]').forEach(function(tr){ tr.onclick=function(){ jlDetail(J,G[tr.dataset.k]); }; });
  }).catch(fail);
}
function jlDetail(J,g){
  var rows=g.L.map(function(t,i){ var p=t.dev!==''&&t.q?t.dev/t.q:null, r=t.r, R=t.k==='R', N=t.k==='N',
    sf=r.START_FLOW!==undefined&&r.START_FLOW!==null?r.START_FLOW:r.FLOW_AWAL, ef=r.END_FLOW!==undefined&&r.END_FLOW!==null?r.END_FLOW:r.FLOW_AKHIR;
    return '<tr><td class="c">'+(i+1)+'</td><td class="c"><span class="bq '+(R?'ok':N?'warn':'')+'">'+(R?'BONGKAR':N?'NON-PO':'TRANSFER')+'</span></td>'+
      '<td class="c mono">'+(R?esc(r.JAM_START||'-')+'–'+esc(r.JAM_STOP||'-'):N?'—':'isi '+esc(r.PENGISIAN||'-'))+'</td>'+
      '<td>'+(R?esc(r.TRANSPORTIR||'')+' · <span class="mono">'+esc(r.NOPOL||'')+'</span><br><small class="mu mono">'+esc(r.NO_DOKUMEN||'')+'</small>':N?'<b>'+esc(r.DARI||'(luar)')+'</b> → <b>'+esc(r.KE)+'</b><br><small class="mu">'+esc(r.JENIS)+(r.SUMBER?' · '+esc(r.SUMBER):'')+(r.UNIT_SUMBER?' · '+esc(r.UNIT_SUMBER):'')+(r.NO_DOKUMEN?' · '+esc(r.NO_DOKUMEN):'')+'</small>':'<b>'+esc(r.DARI)+'</b> → <b>'+esc(r.KE)+'</b>')+'</td>'+
      '<td class="c"><b>'+esc(R?(r.STORAGE||''):(r.KE||''))+'</b></td>'+
      '<td class="r num">'+flowTampil(r,sf)+'</td><td class="c">'+(fs10Row(r)||t.jump==null?'<span class="mu">-</span>':t.jump===0?'<span class="mu">0</span>':'<span class="bq '+(t.rev?'warn':'bad')+'" title="'+(t.rev?esc('Revisi: '+t.rev.a+' · diketahui '+t.rev.g):'Tanpa revisi')+'">'+(t.jump>0?'+':'')+n0(t.jump)+'</span>')+'</td><td class="r num">'+flowTampil(r,ef)+'</td><td class="r num"><b>'+(t.q===''?'-':n0(t.q))+'</b></td><td class="r">'+(t.dev===''?'<span class="mu">-</span>':fdev(Math.round(t.dev)))+'</td>'+
      '<td class="c">'+(p==null?'<span class="mu">-</span>':'<span class="'+(Math.abs(p)>DEV_LIM?'neg':'')+'">'+fpct(p)+'</span>')+'</td><td>'+(t.gl?'<span class="bq warn" title="'+esc(r.ALASAN_GL||r.CATATAN_APPROVAL||'')+'">'+esc(t.gl)+'</span>':'')+'</td></tr>'; }).join('');
  modal(esc(J)+' · '+fdate(g.d)+' · Shift '+(g.sh||'-'),
    '<div class="tk-info"><span>'+g.n+' flow</span><span>Total '+n0(g.q)+' L</span><span>Deviasi '+(g.nd?dev(Math.round(g.dev))+' L · '+fpct(g.qd?g.dev/g.qd:0):'-')+'</span></div>'+
    '<div class="tbl-wrap"><table class="dense"><thead><tr><th>No</th><th>Jenis</th><th>Jam / isi</th><th>Rincian</th><th>Tujuan</th><th>Start flow</th><th>Loncat</th><th>End flow</th><th>Qty</th><th>Deviasi</th><th>%</th><th>Approval GL</th></tr></thead><tbody>'+rows+'</tbody></table></div>',
    '<span class="sp"></span><button class="btn" data-close>Tutup</button>');
  $('#modalRoot .modal').classList.add('m-lg');
}
var JALUR_ALL=['Jalur 1','Jalur 2','Jalur 3','Jalur 4','Jalur 5','Jalur 6','Jalur 7'], JALUR_TRF=JALUR_ALL, JALUR_RCV=['Jalur 5','Jalur 6','Jalur 7'], DEV_LIM=0.003;
function trfForm(r){
  if(!F.gl){ loading(true,'Memuat…'); runC('apiGlList',S.token).then(function(g){F.gl=g;}).catch(function(){F.gl=[];}).then(function(){ loading(false); trfForm(r); }); return; }
  var gl=F.gl||[];
  var seg=function(id,lab,v){return '<div class="field"><label>'+lab+'</label><div class="seg" id="'+id+'">'+[1,2].map(function(x){return '<button type="button" data-v="'+x+'"'+(String(x)===String(v||1)?' class="on"':'')+'>'+x+'</button>';}).join('')+'</div></div>';};
  modal(r.ID?'EDIT TRANSFER':'FORM TRANSFER',
    '<div class="tf">'+
    '<div class="tf-sec"><div class="tf-lb">Waktu</div><div class="tf-g3">'+
      '<div class="field"><label>Tanggal</label><input type="date" id="tD" value="'+esc(r.TANGGAL||fuToday())+'"></div>'+seg('tShift','Shift',r.SHIFT)+seg('tP','Pengisian ke',r.PENGISIAN)+'</div></div>'+
    '<div class="tf-sec"><div class="tf-lb">Rute</div><div class="tf-route">'+
      '<div class="field"><label>Dari</label><select id="tFrom">'+optGroups(r.DARI)+'</select></div><div class="tf-arrow">→</div>'+
      '<div class="field"><label>Ke</label><select id="tTo">'+optGroups(r.KE||(ftCodes(false)[0]))+'</select></div></div>'+
      "<div class=\"mt\">"+segH('tJL','Jalur transfer',[['','Tanpa']].concat(FCjalurOpts(JALUR_TRF,r.JALUR)),r.ID?(r.JALUR||''):FCjalurVal(JALUR_TRF,r.JALUR,F.trfJalur))+'</div></div>'+
    '<div class="tf-sec"><div class="tf-lb">Flowmeter</div><div class="tf-g3">'+
      '<div class="field"><label>Start flow</label><input id="tS" inputmode="decimal" placeholder="0" value="'+esc(fv(r.START_FLOW))+'"></div>'+
      '<div class="field"><label>End flow</label><input id="tE" inputmode="decimal" placeholder="0" value="'+esc(fv(r.END_FLOW))+'"></div>'+
      "<div class=\"tf-qty\" id=\"tQbox\"><small>Qty flow</small><b id=\"tQ\">-</b><span>liter</span></div></div>"+'<div class="mt-x bad hidden" id="tQWarn" role="alert"></div><div class="tf-g2 mt hidden" id="tQtyRow">'+fldH('tQty','Qty manual (liter)',r.QTY,{num:1,ph:'wajib bila flow kosong'})+'</div><div id="tFl"></div>'+FCtrfPhotoHtml()+'</div>'+
    '<div class="tf-sec" id="tSnd"><div class="tf-lb">Sounding FT <span id="tSndFt"></span></div>'+
      '<div class="tf-g4">'+fldH('tSA','Sounding awal (cm)',r.SND_AWAL,{num:1,ph:'sebelum isi'})+fldH('tQA','Stock awal (L)',r.QTY_AWAL,{num:1,ph:'0'})+
        fldH('tSB','Sounding akhir (cm)',r.SND_AKHIR,{num:1,ph:'sesudah isi'})+fldH('tQB','Stock akhir (L)',r.QTY_AKHIR,{num:1,ph:'0'})+'</div>'+
      '<div class="tf-sum"><div><small>Stock awal + flow</small><b id="tExp">-</b></div><div><small>Stock akhir</small><b id="tAct">-</b></div><div><small>Deviasi</small><b id="tDev">-</b></div></div></div>'+
    '<div class="apr hidden" id="tApr"><div class="an-h">APPROVAL GL <span>Deviasi transfer di atas 0,30%, wajib approval GL</span></div><div class="tf-g2">'+
      '<div class="field"><label for="tGL">GL yang approve</label><select id="tGL"><option value="">— pilih GL —</option>'+gl.map(function(g){return '<option value="'+esc(g.nama)+'"'+(g.nama===r.APPROVAL_GL?' selected':'')+'>'+esc(g.nama)+(g.jabatan?' · '+esc(g.jabatan):'')+'</option>';}).join('')+
        (r.APPROVAL_GL&&!gl.some(function(g){return g.nama===r.APPROVAL_GL;})?'<option selected>'+esc(r.APPROVAL_GL)+'</option>':'')+'</select></div>'+
      fldH('tAL','Alasan',r.ALASAN_GL,{ph:'ketik alasan deviasi'})+'</div></div>'+
    '<div class="tf-sec"><div class="field"><label>Keterangan</label><input id="tK" placeholder="opsional" value="'+esc(fv(r.KETERANGAN))+'"></div></div></div>',
    '<button class="btn ghost" data-close>Batal</button><span class="sp"></span>'+(r.ID?'':'<button class="btn ghost" id="tSave2">Simpan &amp; isi lagi</button>')+'<button class="btn" id="tSave">Simpan</button>');
  if(S.mode==='RECEIVING'){ $('#tD').max=fuToday(); $('#tD').min=FCaddDays(fuToday(),-1); }   // penerima lapangan: hari ini / kemarin (server menolak selain itu)
  $('#modalRoot .modal').classList.add('m-lg'); FCtrfPhotoBind($('#modalRoot'),r);   // same width as Form Penerimaan / Fuel Truck; grids fold on small screens
  $('#modalRoot').querySelectorAll('.seg').forEach(function(sg){sg.onclick=function(e){var bt=e.target.closest('button'); if(!bt) return; sg.querySelectorAll('button').forEach(function(x){x.classList.toggle('on',x===bt);});};});
  var segV=function(id){var x=$('#'+id+' .on'); return x?x.dataset.v:'1';};
  var isFt=function(c){ return !!c && !/^FS/i.test(c); }, curT=null;
  var isMt=function(c){ return /^FS1[1-5]$/i.test(c||''); };
  var ftToFs=function(){ return isMt($('#tTo').value)&&!isMt($('#tFrom').value); };
  var flowNum=function(v){ var t=String(v==null?'':v).trim().replace(/\s/g,''); return /^-?\d{1,3}(\.\d{3})+$/.test(t)?Number(t.replace(/\./g,'')):num(t); };   // titik ribuan: 1.234.567 = 1234567
  var qtyToggle=function(){ var show=ftToFs()&&flowNum($('#tS').value)===''&&flowNum($('#tE').value)===''; $('#tQtyRow').classList.toggle('hidden',!show); var hid=fs10Row({DARI:$('#tFrom').value,KE:$('#tTo').value}); $('#tS').type='text'; $('#tE').type='text'; $('#tFl').classList.toggle('hidden',ftToFs()||hid); };   // Start/End tampil angka asli di form (bukan titik password) supaya bisa dicek; tabel/export FS10 tetap tanpa flow
  var dv=function(){ var a=flowNum($('#tS').value),b=flowNum($('#tE').value), f=a===''||b===''?'':b-a, qa=num($('#tQA').value), qb=num($('#tQB').value);
    var ex=qa===''||f===''?'':qa+f, d=ex===''||qb===''?'':qb-ex;
    $('#tExp').textContent=ex===''?'-':n0(ex); $('#tAct').textContent=qb===''?'-':n0(qb);
    $('#tDev').innerHTML=d===''?'-':dev(d)+(f?' <i class="pc">'+fpct(d/f)+'</i>':'');
    var red=isFt($('#tTo').value)&&d!==''&&f>0&&Math.abs(d/f)>DEV_LIM; $('#tApr').classList.toggle('hidden',!red); $('#tApr').dataset.red=red?'1':'';
    $('#tDev').parentNode.classList.toggle('bad',red); };
  var fill=function(){ if(curT){ [['tSA','tQA'],['tSB','tQB']].forEach(function(p){ var s=$('#'+p[0]).value; $('#'+p[1]).value=s===''?'':teraCalc(curT,s,''); }); } dv(); };
  var snd=function(){ var ke=$('#tTo').value, on=isFt(ke); $('#tSnd').classList.toggle('hidden',!on); $('#tSndFt').textContent=ke; curT=null;
    ['tQA','tQB'].forEach(function(id){var x=$('#'+id); x.readOnly=false; x.classList.remove('auto');});
    if(!on) return; dv();
    teraGet(ke).then(function(T){ if($('#tTo')&&$('#tTo').value===ke&&T&&T.vals){ curT=T; ['tQA','tQB'].forEach(function(id){var x=$('#'+id); x.readOnly=true; x.classList.add('auto'); x.title='Otomatis dari tabel tera';}); fill(); } }).catch(function(){}); };
  var q=function(){var a=flowNum($('#tS').value),b=flowNum($('#tE').value), bad=a!==''&&b!==''&&b<a; $('#tQ').textContent=a===''||b===''?'-':n0(b-a); $('#tQbox').classList.toggle('bad',bad);
    var w=$('#tQWarn'); if(w){ w.classList.toggle('hidden',!bad); w.textContent=bad?('⚠ End flow ('+n0(b)+') lebih kecil dari Start flow ('+n0(a)+'). Cek Start/End, mungkin kebalik. Qty = End − Start = '+n0(b-a)+' L. Tidak bisa Simpan.'):''; }
    ['tSave','tSave2'].forEach(function(id){var bt=document.getElementById(id); if(bt) bt.disabled=bad;});
    dv();};
  ['tS','tE'].forEach(function(id){$('#'+id).addEventListener('input',function(){q();qtyToggle();});});
  ['tSA','tSB'].forEach(function(id){$('#'+id).addEventListener('input',fill);}); ['tQA','tQB'].forEach(function(id){$('#'+id).addEventListener('input',dv);});
  $('#tTo').addEventListener('change',function(){snd();qtyToggle();}); $('#tFrom').addEventListener('change',qtyToggle); snd(); q(); qtyToggle();
  var fl=flowLink({box:$('#tFl'),st:$('#tS'),jl:function(){return ftToFs()?'':$('#tJL').value;},d:function(){return $('#tD').value;},sh:function(){return segV('tShift');},id:r.ID||'',isNew:!r.ID,rev:r});
  $('#tJL').addEventListener('input',function(){fl.load();qtyToggle();}); FCjalurTandon($('#tJL'),$('#tFrom'),!r.ID,!!r.DARI); FCtrfSimple(r); $('#tD').addEventListener('change',fl.load); $('#tShift').addEventListener('click',function(){ setTimeout(fl.load,0); });
  var save=function(again){ var rec={ID:r.ID||'',TANGGAL:$('#tD').value,SHIFT:segV('tShift'),PENGISIAN:segV('tP'),DARI:$('#tFrom').value,KE:$('#tTo').value,START_FLOW:$('#tS').value,END_FLOW:$('#tE').value,KETERANGAN:$('#tK').value};
    var on=isFt(rec.KE); rec.SND_AWAL=on?$('#tSA').value:''; rec.QTY_AWAL=on?$('#tQA').value:''; rec.SND_AKHIR=on?$('#tSB').value:''; rec.QTY_AKHIR=on?$('#tQB').value:'';
    rec.JALUR=$('#tJL').value; if(rec.JALUR) F.trfJalur=rec.JALUR; rec.QTY=$('#tQty').value;
    var red=!!$('#tApr').dataset.red; rec.APPROVAL_GL=red?$('#tGL').value:''; rec.ALASAN_GL=red?$('#tAL').value.trim():'';
    if(!rec.TANGGAL){toast('Tanggal wajib diisi');return;}
    var ftfs=isMt(rec.KE)&&!isMt(rec.DARI), fa=flowNum(rec.START_FLOW), fe=flowNum(rec.END_FLOW); if(fa!=='') rec.START_FLOW=fa; if(fe!=='') rec.END_FLOW=fe;
    if(!ftfs&&!rec.JALUR){toast('Jalur wajib diisi');return;}
    if((fa==='')!==(fe==='')){toast('Flow awal dan akhir diisi dua-duanya, atau kosongkan dua-duanya dan isi Qty manual');return;}
    if(fa!==''&&fe<fa){toast('⚠ End flow ('+n0(fe)+') lebih kecil dari Start flow ('+n0(fa)+'). Cek Start/End, mungkin kebalik. Qty = End − Start = '+n0(fe-fa)+' L. Tidak bisa Simpan.',5000);return;}
    if(ftfs&&fa===''&&!(num(rec.QTY)>0)){toast('Qty manual wajib diisi (lebih dari 0) bila flow kosong');$('#tQty').focus();return;}
    if(fa!=='') rec.QTY=fe-fa;
    if(!ftfs&&!fs10Row(rec)&&fl.editing()){ toast('Selesaikan revisi flow awal dulu'); return; }
    if(!ftfs&&!fs10Row(rec)&&fl.blocked()){ toast('Start flow beda dengan flow akhir sebelumnya. Klik Revisi flow awal',4000); return; }
    if(ftfs||fs10Row(rec)){ rec.FLOW_PREV=''; rec.REV_ALASAN=''; rec.REV_GL=''; } else Object.assign(rec,fl.get());
    if(red&&!rec.APPROVAL_GL){toast('Deviasi di atas 0,30%: pilih GL yang approve',3500); $('#tGL').focus(); return;}
    if(red&&!rec.ALASAN_GL){toast('Isi alasan deviasi',3000); $('#tAL').focus(); return;}
    if(FCtrfPhotoBusy()){toast('Foto flowmeter akhir masih diproses, tunggu sebentar'); return;}
    F.trfShift=rec.SHIFT; F.trfP=rec.PENGISIAN; F.trfFrom=rec.DARI; F.trfLastDay=rec.TANGGAL;
    loading(true,'Menyimpan transfer…');
    run('apiFuelSave',S.token,'TRANSFER',rec).then(function(sv){ var s0=sv&&sv[0]; if(s0){ rec.TANGGAL=s0.TANGGAL||rec.TANGGAL; rec.DARI=s0.DARI||rec.DARI; rec.KE=s0.KE||rec.KE; }
      return FCtrfPhotoUpload((s0&&s0.ID)||r.ID).then(function(){return null;},function(e){return e;}); }).then(function(perr){ loading(false);
      if(perr) toast('Transfer '+rec.DARI+' → '+rec.KE+' tersimpan, tetapi foto flowmeter akhir GAGAL diunggah: '+perr.message+' (buka lagi lewat Edit untuk mengulang)',8000);
      else toast('Transfer '+rec.DARI+' → '+rec.KE+' tersimpan');
      var rg=F.trfRng||[fuToday(),fuToday()]; if(rec.TANGGAL<rg[0]||rec.TANGGAL>rg[1]) F.trfRng=[rec.TANGGAL,rec.TANGGAL];
      if(S.mode!=='GENERAL') F.mtDay=rec.TANGGAL;
      pgTrf(); if(again) trfForm({TANGGAL:rec.TANGGAL,SHIFT:rec.SHIFT,PENGISIAN:rec.PENGISIAN,DARI:rec.DARI}); else closeModal(); }).catch(fail); };
  $('#tSave').onclick=function(){save(false);}; var s2=$('#tSave2'); if(s2) s2.onclick=function(){save(true);};
}

/* ================== REPORT TRANSAKSI REFUELING (INPUT APK) ================== */
function refuelReportAoa(rows){
  var aoa=[['Transaction ID','Sumber ID','Unit','Tanggal','Shift','Jam','Volume (L)','HM','FT','Lokasi','Fuelman','Input By','Created','Owner']];
  (rows||[]).forEach(function(x){ aoa.push([x.transaction_id||'',x.id_sumber==='SS6'?'SS6':'FuelCenter',x.unit||'',x.tanggal||'',x.shift||'',x.jam||'',x.volume==null?'':Number(x.volume),x.hm==null?'':Number(x.hm),x.ft||'',x.lokasi||'',x.fuelman||'',x.input_by||'',x.created||'',x.owner||'']); });
  return aoa;
}
/* ================== BELUM TERKIRIM (kontrol admin) ================== */
function btAlasanPendek(t){
  t=String(t||'-');
  var s=t.replace(/^Diedit admin.*$/i,'Diedit admin, tunggu HP sinkron')
    .replace(/^Tertahan di HP.*?boleh dicoba lagi\s*([^,]*).*$/i,'Tertahan HP (lock 5 jam) · coba lagi $1')
    .replace(/^Tertahan di HP.*$/i,'Tertahan HP (lock 5 jam)')
    .replace(/^Ditolak server SS6 dari HP.*$/i,'Ditolak SS6, tunggu HP')
    .replace(/^Belum terkirim dari HP.*$/i,'Belum terkirim, tunggu HP sinkron')
    .replace(/^Belum terkirim:\s*/i,'')
    .replace(/\s*· boleh dicoba lagi\s*/i,' · coba lagi ');
  return s.length>70?s.slice(0,67)+'…':s;
}
function btSebelumnya(p){
  if(!p) return '<br><span class="mu">Sblm: tidak ada (24 j)</span>';
  var m=Number(p.selisih_menit)||0, sel=m>=60?Math.floor(m/60)+'j'+(m%60?' '+(m%60)+'m':''):m+'m';
  return '<br><span class="mu" title="Input sebelumnya unit ini'+(p.sumber==='SS6'?' (dari upload SS6)':'')+'">Sblm: <b>'+esc(p.ft||'-')+'</b> · '+fn0(p.volume)+' L · '+esc(String(p.waktu||'').slice(11,16))+' ('+sel+' lalu)</span>';
}
/* Server mengirim waktu UTC; ditampilkan dalam WITA (dulu tampil 8 jam lebih awal). */
function btWaktu(v){ var s=String(v||''); if(!/(Z|[+-]\d\d:?\d\d)$/.test(s)) return s?s.slice(0,16).replace('T',' '):'-';
  var d=new Date(s); return isNaN(d)?'-':new Date(d.getTime()+8*3600e3).toISOString().slice(0,16).replace('T',' '); }
function btFormHtml(){
  var f=F.btForm||{ft:'FS10',cn:'',lokasi:'Fuel Storage',hm:'',volume:'',tanggal:fuToday(),shift:1};
  var fld=function(n,l,inner,hint){ return '<div class="bt-apk-f"><label><span>'+n+'</span>'+l+'</label>'+inner+(hint?'<small>'+hint+'</small>':'')+'</div>'; };
  return '<div class="bt-apk-head"><h3>Input Admin — seperti APK</h3><p>Untuk upload banyak (mis. FS10) / bantu teman yang kurang input</p></div>'+
    '<div class="bt-apk-body">'+
    fld('1','FUEL TRUCK / SUMBER','<input id="btInFt" list="btDlFt" value="'+esc(f.ft)+'" placeholder="FS10 / 2506"><datalist id="btDlFt"></datalist>')+
    fld('2','KODE UNIT','<input id="btInCn" list="btDlUnit" value="'+esc(f.cn)+'" placeholder="Ketik kode unit"><datalist id="btDlUnit"></datalist>','Ketik kode unit, pilihan muncul seperti APK')+
    fld('3','LOKASI','<input id="btInLok" list="btDlLok" value="'+esc(f.lokasi)+'" placeholder="Fuel Storage"><datalist id="btDlLok"></datalist>')+
    '<div class="bt-apk-2">'+
    fld('4','HOUR METER (HM) <em class="bt-apk-auto">OTOMATIS</em>','<div class="bt-apk-unit hm"><input id="btInHm" type="number" step="any" min="0" value="'+esc(f.hm)+'" placeholder="0"><span>jam</span></div>')+
    fld('5','VOLUME','<div class="bt-apk-unit vol"><input id="btInVol" type="number" step="any" min="0" value="'+esc(f.volume)+'" placeholder="0"><span>liter</span></div>')+
    '</div><div class="bt-apk-hint" id="btInHmInfo">HM terisi dari data terakhir unit, bisa diubah manual.</div>'+
    '<div class="bt-apk-2">'+
    fld('','TANGGAL','<input id="btInTgl" type="date" value="'+esc(f.tanggal)+'">')+
    fld('','SHIFT','<div class="bt-apk-shift"><button type="button" data-bt-shift="1" class="'+(Number(f.shift)===1?'on':'')+'">1</button><button type="button" data-bt-shift="2" class="'+(Number(f.shift)===2?'on':'')+'">2</button></div><select id="btInShift" class="hidden"><option value="1"'+(Number(f.shift)===1?' selected':'')+'>1</option><option value="2"'+(Number(f.shift)===2?' selected':'')+'>2</option></select>')+
    '</div>'+
    fld('','FUELMAN','<div class="bt-apk-fuelman"><b>'+esc((S.user&&S.user.name)||'')+'</b><span>(admin login)</span></div>')+
    '<div id="btInHasil"></div>'+
    '<div class="bt-apk-note">Hasil tampil di sini: Terkirim / Belum terkirim + alasannya.</div></div>';
}
function btInputAdminOpen(){
  modal('',btFormHtml(),
    '<button class="btn ghost" data-close>Batal</button><button class="btn bt-apk-kirim" id="btInKirim">SIMPAN &amp; KIRIM KE SS6</button>');
  var md=$('#modalRoot .modal'); if(md) md.classList.add('bt-apk');
  btInputAdminInit();
}
function btInputAdminInit(){
  var simpan=function(){ F.btForm={ft:$('#btInFt').value,cn:$('#btInCn').value,lokasi:$('#btInLok').value,
    hm:$('#btInHm').value,volume:$('#btInVol').value,tanggal:$('#btInTgl').value,shift:Number($('#btInShift').value)}; };
  ['btInFt','btInCn','btInLok','btInHm','btInVol','btInTgl','btInShift'].forEach(function(id){
    var el=document.getElementById(id); if(el) el.addEventListener('input',simpan); });
  document.querySelectorAll('[data-bt-shift]').forEach(function(b){ b.onclick=function(){
    $('#btInShift').value=b.dataset.btShift;
    document.querySelectorAll('[data-bt-shift]').forEach(function(x){ x.classList.toggle('on',x===b); }); simpan(); }; });
  run('apiBelumInputAdminOptions',S.token).then(function(R){
    var isi=function(id,list){ var d=document.getElementById(id); if(d) d.innerHTML=(list||[]).map(function(x){ return '<option value="'+esc(x)+'">'; }).join(''); };
    isi('btDlFt',R.ft); isi('btDlUnit',R.unit); isi('btDlLok',R.lokasi);
  }).catch(function(){});
  var hmOtomatis=function(){
    var cn=$('#btInCn').value.trim(); if(!cn) return;
    run('apiBelumInputAdminHm',S.token,cn).then(function(R){
      if(R.hm!=null){ $('#btInHm').value=R.hm; }
      $('#btInHmInfo').textContent=R.hm!=null?('HM otomatis: '+String(R.hm).replace('.',',')+' · '+R.sumber+'. Bisa diubah manual.'):('HM: '+R.sumber+'. Isi manual bila tahu.');
      simpan();
    }).catch(function(){});
  };
  $('#btInCn').addEventListener('change',hmOtomatis);
  var kirim=function(confirmLock){
    simpan(); var f=F.btForm;
    var d={ft:f.ft.trim(),cn:f.cn.trim(),lokasi:f.lokasi.trim(),hm:f.hm===''?null:Number(f.hm),
      volume:Number(f.volume),tanggal:f.tanggal,shift:Number(f.shift),confirm_lock:!!confirmLock};
    if(!d.ft||!d.cn||!d.lokasi||!(d.volume>0)||!d.tanggal){ toast('FT, unit, lokasi, volume, dan tanggal wajib benar'); return; }
    var btn=$('#btInKirim'); btn.disabled=true; btn.textContent='Mengirim ke SS6…';
    run('apiBelumInputAdmin',S.token,d).then(function(R){
      btn.disabled=false; btn.textContent='SIMPAN & KIRIM KE SS6';
      if(R.lock){ confirmBox('Lock 5 Jam',R.alasan,function(){ btInputAdminOpen(); kirim(true); }); return; }
      var ok=R.status==='Terkirim'||R.status==='Sudah Ada';
      $('#btInHasil').innerHTML='<div style="padding:10px;border-radius:8px;background:'+(ok?'#e2f2e8':'#fbe3e1')+'"><b>'+esc(R.status||'')+'</b> · '+
        esc(d.cn)+' · '+fn0(d.volume)+' L'+(d.hm!=null?' · HM '+esc(String(d.hm).replace('.',',')):'')+'<br>'+esc(R.alasan||'')+
        '<br><span class="mu">Fuelman: '+esc(R.fuelman||'')+'</span></div>';
      if(ok){ F.btForm.cn=''; F.btForm.volume=''; F.btForm.hm=''; closeModal(); toast(R.status+' · '+d.cn+' · '+fn0(d.volume)+' L'); }
      pgBelumTerkirim();
    }).catch(function(e){ btn.disabled=false; btn.textContent='SIMPAN & KIRIM KE SS6'; fail(e); });
  };
  $('#btInKirim').onclick=function(){ kirim(false); };
}
function pgBelumTerkirim(){
  if(F.btTab==='sarana'){ pgBelumSarana(); return; }   // tab Pengisian Sarana (fc-sarana.js)
  $('#page').innerHTML=pageH('Belum Terkirim','','')+srTabHtml('ft')+
    '<div class="kpis k3" id="btKpi"></div>'+
    '<div class="card tc"><h3><span>Daftar Belum Terkirim</span><span class="tools"><button class="btn sm" id="btInputAdmin">Input Admin</button> <input id="btQ" placeholder="Cari unit / FT / fuelman" style="min-width:200px"></span></h3>'+
    '<div id="btBulk" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:8px 0"></div>'+
    '<div class="tbl-wrap" id="btTbl"><div class="empty">Memuat…</div></div></div>'+
    '<div class="card"><h3><span>Rekap per FT</span></h3><div class="tbl-wrap" id="btRekap"><div class="empty">Memuat…</div></div></div>';
  $('#btInputAdmin').onclick=btInputAdminOpen; srTabBind('ft');
  run('apiBelumTerkirimList',S.token).then(function(R){
    var rows=R.rows||[], dipilih={};
    if($('#srNf')) $('#srNf').textContent='('+R.total+')';
    $('#btKpi').innerHTML=kpiU('Belum terkirim',n0(R.total),'data','semua FT')+
      kpiU('Total volume',n0(Math.round(R.liter||0)),'L','')+
      kpiU('FT',n0((R.rekap_ft||[]).length),'','ada data belum terkirim');
    $('#btRekap').innerHTML='<table class="dense"><thead><tr><th>FT</th><th>Jumlah data</th><th>Volume (L)</th></tr></thead><tbody>'+
      ((R.rekap_ft||[]).map(function(x){ return '<tr><td><b>'+esc(x.ft)+'</b></td><td class="r num">'+n0(x.jumlah)+'</td><td class="r num">'+n0(Math.round(x.liter))+'</td></tr>'; }).join('')||
      '<tr><td colspan="3" class="empty">Tidak ada data belum terkirim</td></tr>')+'</tbody></table>';
    var terpilih=function(){ return rows.filter(function(x){ return dipilih[x.client_id]; }); };
    var drawBulk=function(){
      var sel=terpilih(), liter=sel.reduce(function(a,x){ return a+(Number(x.volume)||0); },0);
      $('#btBulk').innerHTML='<span><b>'+n0(sel.length)+'</b> data dipilih · <b>'+n0(Math.round(liter))+' L</b></span>'+
        '<button class="btn sm" id="btSinkronBanyak"'+(sel.length?'':' disabled')+'>Sinkronisasi Terpilih</button>'+
        '<button class="btn ghost sm" id="btPortalBanyak"'+(sel.length?'':' disabled')+' title="Kirim lewat portal ppa-bib.net">Input Portal Terpilih</button>'+
        '<button class="btn ghost sm" id="btHapusBanyak"'+(sel.length?'':' disabled')+'>Hapus Terpilih</button>';
      var bs=$('#btSinkronBanyak'), bh=$('#btHapusBanyak'), bp=$('#btPortalBanyak');
      if(bs) bs.onclick=function(){ btSinkron(sel); };
      if(bp) bp.onclick=function(){ btPortal(sel); };
      if(bh) bh.onclick=function(){ btHapusBanyak(sel); };
    };
    var draw=function(){
      var q=($('#btQ').value||'').toLowerCase();
      var shown=rows.filter(function(x){ return !q||[x.cn,x.ft,x.nama,x.nrp,x.lokasi,x.status,x.sumber].join(' ').toLowerCase().indexOf(q)>=0; });
      var semuaDipilih=shown.length&&shown.every(function(x){ return dipilih[x.client_id]; });
      $('#btTbl').innerHTML='<table class="dense"><thead><tr><th><input type="checkbox" id="btPilihSemua"'+(semuaDipilih?' checked':'')+' title="Pilih semua yang tampil"></th><th>Waktu isi</th><th>Unit</th><th>FT</th><th>Volume (L)</th><th>HM</th><th>Lokasi</th><th>Fuelman</th><th>Sumber / Status</th><th>Alasan</th><th></th></tr></thead><tbody>'+
        (shown.map(function(x){ return '<tr><td><input type="checkbox" data-bt-pilih="'+esc(x.client_id)+'"'+(dipilih[x.client_id]?' checked':'')+'></td>'+
          '<td>'+esc(btWaktu(x.waktu_isi))+'</td><td><b>'+esc(x.cn||'-')+'</b></td><td>'+esc(x.ft||'-')+
          '</td><td class="r num">'+fn0(x.volume)+'</td><td class="r num">'+(x.hm==null?'-':esc(x.hm))+'</td><td>'+esc(x.lokasi||'-')+'</td><td>'+esc(x.nama||x.nrp||'-')+
          '</td><td>'+esc(x.sumber||'')+'<br>'+esc(x.status||'')+(x.edit_admin?' · Diedit admin':'')+'</td><td style="max-width:240px;white-space:normal;line-height:1.25" title="'+esc(x.alasan||'-')+'">'+esc(btAlasanPendek(x.alasan))+btSebelumnya(x.sebelumnya)+
          '</td><td style="white-space:nowrap"><button class="btn sm" data-bt-sinkron="'+rows.indexOf(x)+'" title="Sinkronisasi Sekarang">Sinkron</button> '+
          '<button class="btn ghost sm" data-bt-portal="'+rows.indexOf(x)+'" title="Input Portal (ppa-bib.net)">Portal</button> '+
          '<button class="btn ghost sm" data-bt-edit="'+rows.indexOf(x)+'">Edit</button> '+
          '<button class="btn ghost sm" data-bt-del="'+rows.indexOf(x)+'">Hapus</button></td></tr>'; }).join('')||
        '<tr><td colspan="11" class="empty">Tidak ada data belum terkirim</td></tr>')+'</tbody></table>';
      var pa=$('#btPilihSemua');
      if(pa) pa.onchange=function(){ shown.forEach(function(x){ if(pa.checked) dipilih[x.client_id]=true; else delete dipilih[x.client_id]; }); draw(); };
      $('#btTbl').querySelectorAll('[data-bt-pilih]').forEach(function(c){ c.onchange=function(){
        if(c.checked) dipilih[c.dataset.btPilih]=true; else delete dipilih[c.dataset.btPilih]; drawBulk(); draw(); }; });
      $('#btTbl').querySelectorAll('[data-bt-portal]').forEach(function(b){ b.onclick=function(){ btPortal([rows[Number(b.dataset.btPortal)]]); }; });
      $('#btTbl').querySelectorAll('[data-bt-edit]').forEach(function(b){ b.onclick=function(){ btEdit(rows[Number(b.dataset.btEdit)]); }; });
      $('#btTbl').querySelectorAll('[data-bt-del]').forEach(function(b){ b.onclick=function(){ btHapus(rows[Number(b.dataset.btDel)]); }; });
      $('#btTbl').querySelectorAll('[data-bt-sinkron]').forEach(function(b){ b.onclick=function(){ btSinkron([rows[Number(b.dataset.btSinkron)]]); }; });
      drawBulk();
    };
    $('#btQ').addEventListener('input',draw); draw();
  }).catch(fail);
}
function btEdit(x){
  var fld=function(l,id,v){ return '<div class="field"><label>'+l+'</label><input id="'+id+'" value="'+esc(v==null?'':v)+'"></div>'; };
  modal('Edit Belum Terkirim',
    fld('Unit','btCn',x.cn)+fld('FT','btFt',x.ft)+fld('Volume (L)','btVol',x.volume)+fld('HM','btHm',x.hm)+fld('Lokasi','btLok',x.lokasi)+
    '<div class="mu">Nilai edit admin yang dipakai saat sinkron. HP menerima tanda Diedit admin saat cek server berikutnya.</div>',
    '<button class="btn ghost" data-close>Batal</button><button class="btn" id="btSave">Simpan</button>');
  $('#btSave').onclick=function(){
    var d={client_id:x.client_id,cn:$('#btCn').value.trim(),ft:$('#btFt').value.trim(),
      volume:Number($('#btVol').value),hm:$('#btHm').value===''?null:Number($('#btHm').value),lokasi:$('#btLok').value.trim()};
    if(!d.cn||!d.ft||!(d.volume>0)){ toast('Unit, FT, dan volume wajib benar'); return; }
    run('apiBelumTerkirimEdit',S.token,d).then(function(){ closeModal(); toast('Data belum terkirim diubah'); pgBelumTerkirim(); }).catch(fail);
  };
}
function btHapus(x){
  confirmBox('Hapus Belum Terkirim',
    'Hapus data '+String(x.cn||'-')+' dari FT '+String(x.ft||'-')+' sebanyak '+n0(Math.round(Number(x.volume)||0))+' L? Data tidak dimasukkan lagi walau HP mengirim ulang.',
    function(){ run('apiBelumTerkirimHapus',S.token,x.client_id).then(function(){ toast('Data belum terkirim dihapus'); pgBelumTerkirim(); }).catch(fail); });
}
function btHapusBanyak(sel){
  var liter=sel.reduce(function(a,x){ return a+(Number(x.volume)||0); },0);
  confirmBox('Hapus Terpilih',
    'Hapus '+n0(sel.length)+' data terpilih, total '+n0(Math.round(liter))+' L? Data terhapus tidak dimasukkan lagi walau HP mengirim ulang.',
    function(){ loading(true,'Menghapus data terpilih…');
      run('apiBelumTerkirimHapusBanyak',S.token,sel.map(function(x){ return x.client_id; })).then(function(R){
        loading(false); toast('Terhapus '+n0(R.terhapus||0)+' dari '+n0(sel.length)+' data'); pgBelumTerkirim();
      }).catch(function(e){ loading(false); fail(e); }); });
}
function btSinkron(sel){
  var liter=sel.reduce(function(a,x){ return a+(Number(x.volume)||0); },0);
  confirmBox('Sinkronisasi Belum Terkirim',
    'Sinkronkan '+n0(sel.length)+' data, total '+n0(Math.round(liter))+' L, ke SS6 sekarang?',
    function(){ loading(true,'Sinkronisasi ke SS6…');
      run('apiBelumTerkirimSinkron',S.token,sel.map(function(x){ return x.client_id; })).then(function(R){
        loading(false);
        var hasil=R.hasil||[];
        modal('Hasil Sinkronisasi',
          '<div class="tbl-wrap"><table class="dense"><thead><tr><th>Data</th><th>Status</th><th>Keterangan</th></tr></thead><tbody>'+
          hasil.map(function(h){ var x=sel.filter(function(y){ return y.client_id===h.client_id; })[0]||{};
            return '<tr><td><b>'+esc(x.cn||'-')+'</b> · '+esc(x.ft||'-')+' · '+fn0(x.volume)+' L</td><td>'+esc(h.status||'')+'</td><td>'+esc(h.alasan||'')+'</td></tr>'; }).join('')+
          '</tbody></table></div>',
          '<button class="btn" data-close>Tutup</button>');
        pgBelumTerkirim();
      }).catch(function(e){ loading(false); fail(e); }); });
}

function btPortal(sel){
  var liter=sel.reduce(function(a,x){ return a+(Number(x.volume)||0); },0);
  confirmBox('Input Portal',
    'Input '+n0(sel.length)+' data, total '+n0(Math.round(liter))+' L, lewat PORTAL ppa-bib.net? Tanggal dan shift sesuai data asli. NRP dan HM tidak ikut tercatat di portal (form portal tidak punya). Tidak kena lock 5 jam. Yang tidak dipilih tidak dikirim.',
    function(){ loading(true,'Input ke portal…');
      run('apiBelumTerkirimPortal',S.token,sel.map(function(x){ return x.client_id; })).then(function(R){
        loading(false);
        var hasil=R.hasil||[];
        modal('Hasil Input Portal',
          '<div class="tbl-wrap"><table class="dense"><thead><tr><th>Data</th><th>Status</th><th>Keterangan</th></tr></thead><tbody>'+
          hasil.map(function(h){ var x=sel.filter(function(y){ return y.client_id===h.client_id; })[0]||{};
            return '<tr><td><b>'+esc(x.cn||'-')+'</b> · '+esc(x.ft||'-')+' · '+fn0(x.volume)+' L</td><td>'+esc(h.status||'')+'</td><td>'+esc(h.alasan||'')+'</td></tr>'; }).join('')+
          '</tbody></table></div>',
          '<button class="btn" data-close>Tutup</button>');
        pgBelumTerkirim();
      }).catch(function(e){ loading(false); fail(e); }); });
}

function pgRefuelReport(){
  var rg=F.refuelRng||[fuToday(),fuToday()], sh=F.refuelShift||'';
  $('#page').innerHTML=pageH('Report Transaksi Refueling','','')+
    uiFilter({aria:'Filter report transaksi refueling',cls:'rp-fb',fields:[
      uiFld('Dari','<input type="date" id="rrA" value="'+rg[0]+'">'),
      uiFld('Sampai','<input type="date" id="rrB" value="'+rg[1]+'">'),
      uiFld('Shift','<select id="rrS">'+opt([['','Semua'],['1','Shift 1'],['2','Shift 2']],sh)+'</select>')],
      meta:'Rentang '+sdate(rg[0])+' – '+sdate(rg[1])+(sh?' · Shift '+sh:' · Semua shift')})+
    '<div class="kpis k3" id="rrKpi"></div>'+
    '<div class="card tc'+tcCls('refuel-report')+'"><h3><span>Transaksi Refueling · '+fdate(rg[0])+' – '+fdate(rg[1])+'</span><span class="tools"><input id="rrQ" type="search" placeholder="Cari FT (mis. 2550)" aria-label="Filter FT" style="min-width:170px">'+tcBtn('refuel-report')+'<span id="rrTarikInfo" class="mu" style="font-size:11px"></span><button type="button" class="btn ghost sm" id="rrTarik" title="Tarik transaksi SS6 terbaru dari portal ppa-bib.net (3 hari terakhir). Portal dianggap benar.">&#10227; Tarik dari portal</button><button type="button" class="btn ghost sm" id="rrXls" title="Export semua baris hasil filter">⬇ Export Data</button></span></h3><div class="tbl-wrap u-hnone" id="rrTbl"><div class="empty">Memuat…</div></div></div>';
  var ch=function(){ var a=$('#rrA').value,b=$('#rrB').value||a; if(!a) return; if(b<a) b=a; F.refuelRng=[a,b]; F.refuelShift=$('#rrS').value; pgRefuelReport(); };
  $('#rrA').onchange=ch; $('#rrB').onchange=ch; $('#rrS').onchange=ch;
  runC('apiRefuelingTransactions',S.token,rg[0],rg[1],sh).then(function(R){
    var all=R.rows||[], rows=all, shown=rows.slice(0,1000);
    $('#rrKpi').innerHTML=kpiU('Transaksi',n0(R.total),'','total '+n0(R.liter)+' L')+
      kpiU('ID SS6',n0(R.id_ss6),'','ketemu di upload PENGELUARAN SS6')+
      kpiU('ID FuelCenter',n0(R.id_sendiri),'','belum ketemu pasangan SS6');
    var drawRr=function(){
    var q=String(($('#rrQ')||{}).value||'').toUpperCase().replace(/[^A-Z0-9]/g,'').replace(/^FT(?=\d)/,'');
    rows=q?all.filter(function(x){ return String(x.ft||'').toUpperCase().replace(/[^A-Z0-9]/g,'').replace(/^FT(?=\d)/,'').indexOf(q)>=0; }):all;
    shown=rows.slice(0,1000);
    var body=shown.map(function(x){ return '<tr><td>'+esc(x.transaction_id||'')+'</td><td class="c">'+(x.id_sumber==='SS6'?'SS6':(x.belum_portal?'<b style="color:#c0392b" title="Tercatat terinput di aplikasi tetapi tidak ada di portal. Kelola di menu Belum Terkirim.">FuelCenter &middot; belum di portal</b>':'FuelCenter'))+'</td><td><b>'+esc(x.unit||'')+'</b></td><td>'+fdate(x.tanggal)+'</td><td class="c">'+esc(x.shift||'-')+'</td><td class="c">'+esc(x.jam||'-')+'</td><td class="r num">'+fn0(x.volume)+'</td><td class="r num">'+(x.hm==null?'<span class="mu">-</span>':String(x.hm).replace('.',','))+'</td><td>'+esc(x.ft||'')+'</td><td>'+esc(x.lokasi||'-')+'</td><td>'+esc(x.fuelman||'-')+'</td><td>'+esc(x.input_by||'-')+'</td><td>'+esc(x.created||'-')+'</td><td>'+esc(x.owner||'-')+'</td></tr>'; }).join('');
    $('#rrTbl').innerHTML='<table class="dense"><thead><tr><th>Transaction ID</th><th>Sumber ID</th><th>Unit</th><th>Tanggal</th><th>Shift</th><th>Jam</th><th>Volume (L)</th><th>HM</th><th>FT</th><th>Lokasi</th><th>Fuelman</th><th>Input By</th><th>Created</th><th>Owner</th></tr></thead><tbody>'+
      (body||'<tr><td colspan="14" class="empty">Belum ada transaksi APK pada rentang ini</td></tr>')+'</tbody></table>'+
      (rows.length>shown.length?'<div class="empty">Menampilkan 1.000 dari '+n0(rows.length)+' transaksi. Export Data berisi semuanya.</div>':'');
    tcOpt($('#rrTbl table'),[1,9,11,12,13]);
    };
    $('#rrQ').addEventListener('input',drawRr); drawRr();
    $('#rrTarik').onclick=function(){ loading(true,'Menarik data dari portal…'); run('apiPortalTarik',S.token,3).then(function(R){ loading(false); toast('Portal: '+n0(R.baru)+' baru, '+n0(R.diperbarui)+' diperbarui ('+n0(R.dibaca)+' baris dibaca)',6000); pgRefuelReport(); }).catch(function(e){ loading(false); fail(e); }); };
    run('apiPortalStatus',S.token).then(function(R){ var el=$('#rrTarikInfo'); if(el&&R&&R.terakhir) el.textContent='Sinkron portal terakhir '+R.terakhir.slice(5)+(R.ok===false?' (gagal)':'')+' '; }).catch(function(){});
    $('#rrXls').onclick=function(){
      if(!rows.length){ toast('Belum ada data untuk di-export'); return; }
      var wb=XLSX.utils.book_new(), ws=XLSX.utils.aoa_to_sheet(refuelReportAoa(rows));
      ws['!cols']=[{wch:28},{wch:12},{wch:14},{wch:12},{wch:7},{wch:10},{wch:12},{wch:12},{wch:10},{wch:14},{wch:18},{wch:14},{wch:20},{wch:14}];
      ws['!views']=[{state:'frozen',ySplit:1}];
      XLSX.utils.book_append_sheet(wb,ws,'Refueling Transaction');
      var nm='Report-Transaksi-Refueling_'+rg[0]+'_sd_'+rg[1]+(sh?'_Shift-'+sh:'')+'.xlsx';
      XLSX.writeFile(wb,nm); toast('Export '+nm+': '+n0(rows.length)+' transaksi',5000);
    };
  }).catch(fail);
}

/* ================== REKAP FUEL TRANSAKSI (GRID FT) ================== */
/* Export Rekap Fuel Transaksi: laporan siap pakai (judul, header abu-abu, baris
   selang-seling putih/hijau muda, angka ribuan, total, freeze, print setup).
   XLSX bawaan tidak menulis style, jadi workbook disusun sendiri (zip store). */
function ftRekapAoa(code,rg,sl){
  var byDay={}, days=[];
  sl.forEach(function(o){ if(!byDay[o.d]){byDay[o.d]=[];days.push(o.d);} byDay[o.d].push(o); });
  var T={fs:0,tin:0,flow:0,tout:0};
  var aoa=[['FT '+code+' \u00b7 '+fdate(rg[0])+' \u2013 '+fdate(rg[1])],[],
    ['Tanggal','Shift','Pengisian','Stock awal','Terima dari FS','Transfer in','Total IN','Flow awal','Flow akhir','Groundtest','Qty flow','Total pengeluaran','Transfer out','Stock akhir','Sounding','Qty sounding','Deviasi','Keterangan']];
  var blank=function(v){ return v===''||v==null?'':v; };
  days.forEach(function(d){ var L=byDay[d];
    L.forEach(function(o){ var sh=L.filter(function(x){return x.s===o.s;});
      var inS=sh.reduce(function(a,x){return a+x.terimaFS+x.transferIn;},0), outS=sh.reduce(function(a,x){return a+x.qtyFlow;},0);
      T.fs+=o.terimaFS; T.tin+=o.transferIn; T.flow+=o.qtyFlow; T.tout+=fn(o.transferOut);
      aoa.push([fdate(d),o.s,o.p===1?'Pertama':'Kedua',o.awal,o.terimaFS||'',o.transferIn||'',inS,
        String(code).toUpperCase()==='FS10'?'':blank(o.flowAwal),String(code).toUpperCase()==='FS10'?'':blank(o.flowAkhir),blank(o.ground),o.qtyFlow,outS,o.transferOut||'',o.akhir,
        (o.sounding===''||o.sounding==null?'':Number(o.sounding)),blank(o.qty),blank(o.dev),o.ket||'']);
    });
  });
  if(sl.length) aoa.push(['','','','TOTAL',T.fs,T.tin,T.fs+T.tin,'','','',T.flow,T.flow,T.tout,'','','','','']);
  return aoa;
}
function fcXlsxEsc(v){ return String(v==null?'':v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function fcXlsxCol(i){ var s=''; i++; while(i>0){ var m=(i-1)%26; s=String.fromCharCode(65+m)+s; i=Math.floor((i-1)/26); } return s; }
function fcXlsxCrc(bytes){ var table=fcXlsxCrc.t; if(!table){ table=fcXlsxCrc.t=[]; for(var n=0;n<256;n++){ var c=n; for(var k=0;k<8;k++) c=c&1?0xEDB88320^(c>>>1):c>>>1; table[n]=c>>>0; } }
  var crc=0xFFFFFFFF; for(var i=0;i<bytes.length;i++) crc=table[(crc^bytes[i])&255]^(crc>>>8); return (crc^0xFFFFFFFF)>>>0; }
function fcXlsxZip(files){
  var enc=new TextEncoder(), chunks=[], central=[], offset=0;
  files.forEach(function(f){ var name=enc.encode(f.name), data=enc.encode(f.text), crc=fcXlsxCrc(data);
    var h=new DataView(new ArrayBuffer(30));
    h.setUint32(0,0x04034b50,true); h.setUint16(4,20,true); h.setUint16(6,0x0800,true);
    h.setUint32(14,crc,true); h.setUint32(18,data.length,true); h.setUint32(22,data.length,true); h.setUint16(26,name.length,true);
    chunks.push(new Uint8Array(h.buffer),name,data);
    var c=new DataView(new ArrayBuffer(46));
    c.setUint32(0,0x02014b50,true); c.setUint16(4,20,true); c.setUint16(6,20,true); c.setUint16(8,0x0800,true);
    c.setUint32(16,crc,true); c.setUint32(20,data.length,true); c.setUint32(24,data.length,true);
    c.setUint16(28,name.length,true); c.setUint32(42,offset,true);
    central.push(new Uint8Array(c.buffer),name); offset+=30+name.length+data.length; });
  var cdSize=central.reduce(function(a,x){return a+x.length;},0);
  var e=new DataView(new ArrayBuffer(22));
  e.setUint32(0,0x06054b50,true); e.setUint16(8,files.length,true); e.setUint16(10,files.length,true);
  e.setUint32(12,cdSize,true); e.setUint32(16,offset,true);
  var all=chunks.concat(central,[new Uint8Array(e.buffer)]), out=new Uint8Array(all.reduce(function(a,x){return a+x.length;},0)), pos=0;
  all.forEach(function(x){ out.set(x,pos); pos+=x.length; }); return out;
}
/* style: 0 judul, 1 header, 2 putih, 3 hijau, 4 putih angka, 5 hijau angka,
   6 putih tengah, 7 hijau tengah, 8 total, 9 total angka, 10 sounding putih, 11 sounding hijau */
function fcXlsxStyles(){
  var thin='<border><left style="thin"><color rgb="FFBFBFBF"/></left><right style="thin"><color rgb="FFBFBFBF"/></right><top style="thin"><color rgb="FFBFBFBF"/></top><bottom style="thin"><color rgb="FFBFBFBF"/></bottom></border>';
  var xf=function(font,fill,fmt,align){ return '<xf numFmtId="'+fmt+'" fontId="'+font+'" fillId="'+fill+'" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment '+align+'/></xf>'; };
  var L='horizontal="left" vertical="center"', C='horizontal="center" vertical="center" wrapText="1"', R='horizontal="right" vertical="center"';
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    +'<numFmts count="4"><numFmt numFmtId="164" formatCode="#,##0"/><numFmt numFmtId="165" formatCode="#,##0.00"/><numFmt numFmtId="166" formatCode="0.00%"/><numFmt numFmtId="167" formatCode="#,##0.0000"/></numFmts>'
    +'<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font></fonts>'
    +'<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
    +'<fill><patternFill patternType="solid"><fgColor rgb="FFD9D9D9"/></patternFill></fill>'
    +'<fill><patternFill patternType="solid"><fgColor rgb="FFE2EFDA"/></patternFill></fill>'
    +'<fill><patternFill patternType="solid"><fgColor rgb="FFDDEBF7"/></patternFill></fill></fills>'
    +'<borders count="2"><border/><border>'+thin.slice(8,-9)+'</border></borders>'
    +'<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    +'<cellXfs count="18">'
    +xf(2,0,0,L)+xf(1,2,0,C)
    +xf(0,0,0,L)+xf(0,3,0,L)+xf(0,0,164,R)+xf(0,3,164,R)+xf(0,0,0,C)+xf(0,3,0,C)
    +xf(1,4,0,R)+xf(1,4,164,R)+xf(0,0,165,R)+xf(0,3,165,R)+xf(0,0,166,R)+xf(0,3,166,R)+xf(0,0,167,R)+xf(0,3,167,R)+xf(1,4,166,R)+xf(1,4,165,R)
    +'</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
}
function fcXlsxSheetXml(sh){
  var aoa=sh.aoa, ncol=aoa[2].length, last=fcXlsxCol(ncol-1), rows='';
  aoa.forEach(function(row,ri){
    var o=sh.opts||{}, isTitle=ri===0, isHead=ri===2, isTotal=ri>2&&row[o.totalCol==null?3:o.totalCol]==='TOTAL', green=ri>2&&!isTotal&&(ri%2===0);
    rows+='<row r="'+(ri+1)+'"'+(isTitle?' ht="22" customHeight="1"':isHead?' ht="30" customHeight="1"':'')+'>';
    for(var ci=0;ci<ncol;ci++){ var v=row[ci], ref=fcXlsxCol(ci)+(ri+1);
      if(ri===1) continue;
      var dec=o.dec||[14], ctr=o.ctr||[1,2], pct=o.pct||[], dec4=o.dec4||[];
      var st=isTitle?0:isHead?1:isTotal?(pct.indexOf(ci)>=0?16:dec.indexOf(ci)>=0?17:typeof v==='number'?9:8):green?(pct.indexOf(ci)>=0?13:dec4.indexOf(ci)>=0?15:dec.indexOf(ci)>=0?11:typeof v==='number'?5:ctr.indexOf(ci)>=0?7:3):(pct.indexOf(ci)>=0?12:dec4.indexOf(ci)>=0?14:dec.indexOf(ci)>=0?10:typeof v==='number'?4:ctr.indexOf(ci)>=0?6:2);
      if(v===''||v==null||(typeof v==='number'&&!isFinite(v))) rows+='<c r="'+ref+'" s="'+st+'"/>';
      else if(typeof v==='number') rows+='<c r="'+ref+'" s="'+st+'"><v>'+v+'</v></c>';
      else rows+='<c r="'+ref+'" s="'+st+'" t="inlineStr"><is><t xml:space="preserve">'+fcXlsxEsc(v)+'</t></is></c>';
    }
    rows+='</row>';
  });
  var cols=sh.cols.map(function(w,i){ return '<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>'; }).join('');
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    +'<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>'
    +'<sheetViews><sheetView workbookViewId="0"><pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A4" sqref="A4"/></sheetView></sheetViews>'
    +'<sheetFormatPr defaultRowHeight="15"/><cols>'+cols+'</cols><sheetData>'+rows+'</sheetData>'
    +'<mergeCells count="1"><mergeCell ref="A1:'+last+'1"/></mergeCells>'
    +'<printOptions horizontalCentered="1"/><pageMargins left="0.25" right="0.25" top="0.4" bottom="0.4" header="0.2" footer="0.2"/>'
    +'<pageSetup paperSize="8" orientation="landscape" fitToWidth="1" fitToHeight="0"/>'
    +'<headerFooter><oddFooter>&amp;C&amp;P / &amp;N</oddFooter></headerFooter></worksheet>';
}
function fcStyledXlsx(sheets){
  var files=[{name:'[Content_Types].xml',text:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
      +sheets.map(function(_,i){return '<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';}).join('')+'</Types>'},
    {name:'_rels/.rels',text:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'},
    {name:'xl/workbook.xml',text:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
      +sheets.map(function(sh,i){return '<sheet name="'+fcXlsxEsc(sh.name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>';}).join('')
      +'</sheets><definedNames>'+sheets.map(function(sh,i){return '<definedName name="_xlnm.Print_Titles" localSheetId="'+i+'">\''+fcXlsxEsc(String(sh.name).replace(/'/g,"''"))+'\'!$1:$3</definedName>';}).join('')+'</definedNames></workbook>'},
    {name:'xl/_rels/workbook.xml.rels',text:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      +sheets.map(function(_,i){return '<Relationship Id="rId'+(i+1)+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>';}).join('')
      +'<Relationship Id="rId'+(sheets.length+1)+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'},
    {name:'xl/styles.xml',text:fcXlsxStyles()}];
  sheets.forEach(function(sh,i){ files.push({name:'xl/worksheets/sheet'+(i+1)+'.xml',text:fcXlsxSheetXml(sh)}); });
  return fcXlsxZip(files);
}
function fcXlsxDownload(sheets,nm){
  var blob=new Blob([fcStyledXlsx(sheets)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  var a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=nm; document.body.appendChild(a); a.click();
  setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); },500);
}
function ftRekapSheet(code,rg,sl){
  var aoa=ftRekapAoa(code,rg,sl);
  var base=[17,7,11,12,14,11,11,14,14,11,11,17,12,12,10,13,10,18];
  var cols=base.map(function(w,ci){ var m=w;
    aoa.slice(2).forEach(function(row){ var v=row[ci]; if(v===''||v==null) return;
      var len=typeof v==='number'?String(Math.round(Math.abs(v))).length+Math.floor((String(Math.round(Math.abs(v))).length-1)/3)+2:String(v).length+2;
      m=Math.max(m,len); });
    return Math.min(ci===17?30:19,m); });
  return {name:String(code).replace(/[\\\/:*?"<>|]/g,' ').slice(0,31)||'FT',aoa:aoa,cols:cols};
}
function ftRekapExportOne(code,rg,sl){
  if(!sl||!sl.length){ toast('Belum ada data untuk di-export'); return; }
  var nm='Rekap-Fuel-Transaksi-FT-'+code+'_'+rg[0]+'_sd_'+rg[1]+'.xlsx';
  fcXlsxDownload([ftRekapSheet(code,rg,sl)],nm); toast('Export '+nm,5000);
}
function ftRekapExportAll(list,rg){
  if(!list.length){ toast('Belum ada FT untuk di-export'); return; }
  var sheets=[], gagal=[], i=0, used={};
  var next=function(){
    if(i>=list.length){ loading(false);
      if(!sheets.length){ toast('Export semua FT gagal, coba lagi',5000); return; }
      var nm='Rekap-Fuel-Transaksi-All-FT_'+rg[0]+'_sd_'+rg[1]+'.xlsx';
      fcXlsxDownload(sheets,nm);
      toast('Export '+nm+': '+sheets.length+' sheet FT'+(gagal.length?' \u00b7 gagal: '+gagal.join(', '):''),6000);
      return; }
    var code=list[i++]; loading(true,'Export FT '+code+' ('+i+'/'+list.length+')\u2026');
    runC('apiFuelFtRange',S.token,code,rg[0],rg[1]).then(function(R){
      var sh=ftRekapSheet(code,rg,R.slots||[]), base=sh.name, k=2;
      while(used[sh.name]) sh.name=base.slice(0,28)+' '+(k++);
      used[sh.name]=1; sheets.push(sh);
    }).catch(function(){ gagal.push(code); }).then(next);
  };
  next();
}
/* Validasi total pengeluaran: flow ke unit (groundtest sudah dikurangkan di qtyFlow)
   dibandingkan total rincian SS6/input teman. Sama hijau, beda merah. */
function ftPengeluaranModal(code,d,s,outS,ground,group){
  var rows=(group&&group.rows)||[], tot=group?Number(group.total)||0:0, sel=Math.round((tot-outS)*100)/100, sama=Math.round(sel)===0;
  var body=rows.map(function(x){ return '<tr><td class="c">'+esc(String(x.jam||'-').slice(0,5))+'</td><td><b>'+esc(x.unit||'-')+'</b></td><td class="r num">'+fn0(x.volume)+'</td><td class="r num">'+(x.hm==null?'<span class="mu">-</span>':String(x.hm).replace('.',','))+'</td><td>'+esc(x.lokasi||'-')+'</td><td>'+esc(x.fuelman||x.input_by||'-')+'</td><td class="c">'+(x.id_sumber==='SS6'?'SS6':'FuelCenter')+'</td></tr>'; }).join('');
  modal('RINCIAN PENGELUARAN FT '+code,
    '<div class="tf"><div class="tk-info"><span>'+fdate(d)+'</span><span>Shift '+s+'</span><span>FT '+esc(code)+'</span></div>'+
    '<div class="kpis k3">'+kpiU('Total pengeluaran flow',n0(outS),'L','ke unit')+
    kpiU('Total rincian',n0(tot),'L',rows.length+' transaksi SS6 / input teman')+
    kpiU('Selisih',n0(sel),'L',sama?'sama':'tidak sama',sama?'ok':'bad')+'</div>'+
    (ground?'<div class="note">Groundtest '+n0(ground)+' L di luar validasi ini.</div>':'')+
    '<div class="tbl-wrap"><table class="dense"><thead><tr><th>Jam</th><th>Unit</th><th>Volume (L)</th><th>HM</th><th>Lokasi</th><th>Fuelman</th><th>Sumber</th></tr></thead><tbody>'+
    (body||'<tr><td colspan="7" class="empty">Belum ada rincian SS6 / input teman</td></tr>')+
    '</tbody><tfoot><tr><td colspan="2">TOTAL</td><td class="r num"><b class="'+(sama?'u-ok':'neg')+'">'+n0(tot)+'</b></td><td colspan="4"><span class="chip '+(sama?'ok':'bad')+'">'+(sama?'SESUAI':'TIDAK SAMA')+'</span></td></tr></tfoot></table></div></div>',
    '<button class="btn ghost" data-close>Tutup</button>');
  $('#modalRoot .modal').classList.add('m-lg');
}
function pgFtGrid(){
  var list=(F.init.storages||[]).filter(function(x){return x.jenis!=='MAINTANK'&&(x.aktif||F.ftOff);}).map(function(x){return x.kode;});
  var code=F.ftCode&&list.indexOf(F.ftCode)>=0?F.ftCode:list[0];
  var rg=F.ftRng||[fuMonth()+'-01',fuToday()];
  $('#page').innerHTML=pageH('Rekap Fuel Transaksi','','')+
    uiFilter({aria:'Filter fuel truck',cls:'rp-fb',fields:[uiFld('Fuel truck','<select id="gF" class="ft-sel">'+opt(list,code)+'</select>'),uiFld('Dari','<input type="date" id="gA" value="'+rg[0]+'">'),uiFld('Sampai','<input type="date" id="gB" value="'+rg[1]+'">'),
      '<label class="rd-fld chk-fld"><span>&nbsp;</span><span class="chk"><input type="checkbox" id="gOff"'+(F.ftOff?' checked':'')+'> FT non-aktif</span></label>'],
      meta:list.length+' FT'+(F.ftOff?' (termasuk non-aktif)':' aktif')+' · rentang '+sdate(rg[0])+' – '+sdate(rg[1])})+
    '<div class="kpis k3" id="gKpi"></div>'+
    '<div class="card tc'+tcCls('ft')+'"><h3><span>FT '+esc(code||'-')+' · '+fdate(rg[0])+' – '+fdate(rg[1])+'</span><span class="tools">'+tcBtn('ft')+'<button type="button" class="btn ghost sm xp" id="gXls" title="Export FT ini saja">⬇ Export</button><button type="button" class="btn ghost sm" id="gXlsAll" title="Satu file: satu sheet per FT">⬇ Export All</button></span></h3><div class="tbl-wrap u-hnone" id="gTbl"><div class="empty">Memuat…</div></div></div>';
  $('#gXls').onclick=function(){ var x=F.ftExport; if(x&&x.code===code&&x.rg[0]===rg[0]&&x.rg[1]===rg[1]) ftRekapExportOne(code,rg,x.slots); else toast('Data masih dimuat, tunggu sebentar'); };
  $('#gXlsAll').onclick=function(){ ftRekapExportAll(list,rg); };
  $('#gF').onchange=function(){F.ftCode=this.value;pgFtGrid();};
  var ch=function(){var a=$('#gA').value,b=$('#gB').value||a; if(!a) return; if(b<a) b=a; F.ftRng=[a,b]; pgFtGrid();};
  $('#gA').onchange=ch; $('#gB').onchange=ch; $('#gOff').onchange=function(){F.ftOff=this.checked;pgFtGrid();};
  if(!code){ $('#gTbl').innerHTML='<div class="empty">Belum ada FT aktif. Atur di menu STOCK AWAL.</div>'; return; }
  F.ftCode=code;
  Promise.all([runC('apiFuelFtRange',S.token,code,rg[0],rg[1]),
    runC('apiFtPengeluaran',S.token,code,rg[0],rg[1]).catch(function(){return null;})]).then(function(RR){
    var R=RR[0], valGroups=(RR[1]&&RR[1].groups)||null;
    var sl=R.slots, byDay={}, days=[]; F.ftExport={code:code,rg:rg,slots:sl};
    sl.forEach(function(o){ if(!byDay[o.d]){byDay[o.d]=[];days.push(o.d);} byDay[o.d].push(o); });
    var T={fs:0,tin:0,flow:0,tout:0,gr:0}, rows='';
    days.forEach(function(d){ var L=byDay[d];
      L.forEach(function(o,i){ var sh=L.filter(function(x){return x.s===o.s;}), first=sh[0]===o;
        var inS=sh.reduce(function(a,x){return a+x.terimaFS+x.transferIn;},0), outS=sh.reduce(function(a,x){return a+x.qtyFlow;},0), grS=sh.reduce(function(a,x){return a+(fn(x.ground)||0);},0);
        var vg=valGroups?valGroups[d+'|'+o.s]:null, vTot=vg?Number(vg.total)||0:0, vOk=valGroups?Math.round(vTot-outS)===0:null;
        T.fs+=o.terimaFS; T.tin+=o.transferIn; T.flow+=o.qtyFlow; T.tout+=fn(o.transferOut); T.gr+=fn(o.ground)||0;
        rows+='<tr class="click'+(i===0?' ft-first':'')+'" data-d="'+d+'" data-s="'+o.s+'">'+
          (i===0?'<td rowspan="'+L.length+'"><b>'+fdate(d)+'</b></td>':'')+
          (first?'<td rowspan="'+sh.length+'" class="c"'+(o.lokasi?' title="Lokasi: '+esc(o.lokasi)+'"':'')+'>'+o.s+'</td>':'')+
          '<td class="c">'+(o.p===1?'Pertama':'Kedua')+'</td><td class="r num">'+n0(o.awal)+'</td>'+
          '<td class="r num">'+fn0(o.terimaFS||'')+'</td><td class="r num">'+fn0(o.transferIn||'')+'</td>'+
          (first?'<td rowspan="'+sh.length+'" class="r num tot">'+n0(inS)+'</td>':'')+
          '<td class="r num">'+(String(code).toUpperCase()==='FS10'?'-':fn0(o.flowAwal))+'</td><td class="r num">'+(String(code).toUpperCase()==='FS10'?'-':fn0(o.flowAkhir))+'</td><td class="r num">'+fn0(o.ground)+'</td>'+
          '<td class="r num">'+n0(o.qtyFlow)+'</td>'+(first?'<td rowspan="'+sh.length+'" class="r num tot"><button type="button" class="ft-val'+(vOk===null?'':vOk?' ok':' bad')+'" data-val-d="'+d+'" data-val-s="'+o.s+'" data-val-out="'+outS+'" data-val-gr="'+grS+'" title="Klik untuk rincian pengeluaran SS6 / input teman">'+n0(outS)+'</button></td>':'')+
          '<td class="r num">'+fn0(o.transferOut||'')+'</td><td class="r num"><b>'+n0(o.akhir)+'</b></td>'+
          '<td class="r num">'+(o.sounding===''||o.sounding==null?'<span class="mu">-</span>':String(o.sounding).replace('.',','))+'</td><td class="r num">'+fn0(o.qty)+'</td><td class="r">'+fdev(o.dev)+'</td><td>'+esc(o.ket||'')+'</td></tr>';
      });
    });
    $('#gTbl').innerHTML='<table class="dense ftv"><thead><tr><th>Tanggal</th><th>Shift</th><th>Pengisian</th><th>Stock awal</th><th>Terima dari FS</th><th>Transfer in</th><th>Total IN</th><th>Flow awal</th><th>Flow akhir</th><th>Groundtest</th><th>Qty flow</th><th>Total pengeluaran</th><th>Transfer out</th><th>Stock akhir</th><th>Sounding</th><th>Qty sounding</th><th>Deviasi</th><th>Keterangan</th></tr></thead><tbody>'+
      (rows||'<tr><td colspan="18" class="empty">Belum ada data</td></tr>')+'</tbody>'+
      (rows?'<tfoot><tr><td colspan="4">TOTAL</td><td class="r num">'+n0(T.fs)+'</td><td class="r num">'+n0(T.tin)+'</td><td class="r num">'+n0(T.fs+T.tin)+'</td><td colspan="3"></td><td class="r num">'+n0(T.flow)+'</td><td class="r num">'+n0(T.flow)+'</td><td class="r num">'+n0(T.tout)+'</td><td colspan="5"></td></tr></tfoot>':'')+'</table>';
    tcOpt($('#gTbl table'),[5,7,8,12,14,17]);
    var last=null, nGr=0; sl.forEach(function(o){ if(o.sounding!==''&&o.sounding!=null) last=o; if(fn(o.ground)) nGr++; });
    if(!(T.flow||T.fs||T.tin||T.gr||T.tout)){ var gk=$('#gKpi'); gk.className=''; gk.innerHTML='<div class="card">'+uiEmpty('FT '+esc(code)+' tanpa pengeluaran, penerimaan atau groundtest pada rentang ini',''+(last?'Sounding terakhir '+sdate(last.d)+' shift '+last.s+'.':''))+'</div>'; }
    else $('#gKpi').innerHTML=kpiU('Total keluar',n0(T.flow),'L','qty flowmeter · '+days.length+' hari · '+(last?'sounding '+sdate(last.d)+' shift '+last.s:'belum ada sounding'))+
      kpiU('Terima dari FS',n0(T.fs),'L',T.tin?'transfer in '+n0(T.tin)+' L':'tanpa transfer in')+
      kpiU('Groundtest',n0(T.gr),'L',nGr?nGr+' kali groundtest':'tanpa groundtest');
    $('#gTbl').querySelectorAll('tr[data-d]').forEach(function(tr){tr.onclick=function(){ var d=tr.dataset.d, s=+tr.dataset.s;
      F.grid={ft:[{kode:code,jenis:R.jenis,aktif:R.aktif,slots:sl.filter(function(o){return o.d===d&&o.s===s;})}]}; ftForm(0,d,s); };});   // langsung dari data yang sudah dimuat
    $('#gTbl').querySelectorAll('[data-val-d]').forEach(function(b){ b.onclick=function(e){ e.stopPropagation();
      var d=b.dataset.valD, s=+b.dataset.valS, outS=Number(b.dataset.valOut)||0, gr=Number(b.dataset.valGr)||0;
      if(valGroups){ ftPengeluaranModal(code,d,s,outS,gr,valGroups[d+'|'+s]||null); return; }
      loading(true,'Memuat rincian pengeluaran…');
      runC('apiFtPengeluaran',S.token,code,d,d).then(function(V){ loading(false);
        ftPengeluaranModal(code,d,s,outS,gr,(V.groups||{})[d+'|'+s]||null); }).catch(fail);
    }; });
  }).catch(fail);
}
function ftForm(fi,d,s){
  var G=F.grid, ft=G.ft[fi], S0=ft.slots, lokList=F.init.lokasi||[];
  var inp=function(pi,f,lab,val,cls){return '<div class="field"><label>'+lab+'</label><input data-p="'+pi+'" data-f="'+f+'"'+((f==='FLOW_AWAL'||f==='FLOW_AKHIR')&&String(ft.kode).toUpperCase()==='FS10'?' type="password"':'')+(f==='KETERANGAN'?' placeholder="opsional"':' inputmode="decimal" placeholder="0"')+' value="'+esc(val===0&&f==='TRANSFER_IN'?'':fv(val))+'"></div>';};
  var card=function(o,pi){ return '<div class="pg-card"><div class="pg-h"><b>Pengisian '+(o.p===1?'pertama':'kedua')+'</b><span>Stock awal <b id="ffAw'+pi+'">-</b></span><span>Terima FS <b id="ffTf'+pi+'">-</b></span></div><div class="pg-b">'+
    '<div class="tf-lb">Flowmeter</div><div class="tf-g3">'+inp(pi,'FLOW_AWAL','Flow awal',o.flowAwal)+inp(pi,'FLOW_AKHIR','Flow akhir',o.flowAkhir)+inp(pi,'GROUNDTEST','Groundtest',o.ground)+'</div>'+FCftPhotoHtml(pi)+
    '<div class="tf-lb">Transfer</div><div class="tf-g2"><div class="calc">IN '+n0(o.transferIn)+'</div><div class="calc">OUT '+n0(fn(o.transferOut))+'</div></div>'+
    '<div class="tf-lb">Sounding</div><div class="tf-g2">'+inp(pi,'SOUNDING','Sounding (cm)',o.sounding)+inp(pi,'SOUNDING_QTY','Qty sounding (L)',o.qty)+'</div>'+
    '<div class="tf-g1">'+inp(pi,'KETERANGAN','Keterangan',o.ket)+'</div></div>'+
    '<div class="pg-f"><div><small>Qty flow</small><b id="ffQf'+pi+'">-</b></div><div><small>Stock akhir</small><b id="ffAk'+pi+'">-</b></div><div><small>Deviasi</small><b id="ffDv'+pi+'">-</b></div></div></div>'; };
  modal('FORM FUEL TRUCK · '+ft.kode,
    '<div class="tf"><div class="tk-info"><span>'+fdate(d)+'</span><span>Shift '+s+'</span><span>'+esc(ft.kode)+'</span></div>'+
    '<div class="field"><label>Lokasi</label><input id="ffLok" list="dlLok2" placeholder="pilih / ketik lokasi" value="'+esc(S0[0].lokasi||'')+'"><datalist id="dlLok2">'+lokList.map(function(x){return '<option value="'+esc(x)+'">';}).join('')+'</datalist></div>'+
    '<div class="pg-grid">'+S0.map(card).join('')+'</div></div>',
    '<button class="btn ghost" data-close>Batal</button><span class="sp"></span><button class="btn" id="ffSave">Simpan</button>');
  $('#modalRoot .modal').classList.add('m-lg');
  var M=$('#modalRoot'); FCftPhotoBind(M,S0);
  var g=function(pi,f){var x=M.querySelector('[data-p="'+pi+'"][data-f="'+f+'"]'); return x?num(x.value):'';};
  var calc=function(){ var book=S0[0].awal;
    S0.forEach(function(o,pi){ var qf=(g(pi,'FLOW_AWAL')===''||g(pi,'FLOW_AKHIR')==='')?0:g(pi,'FLOW_AKHIR')-g(pi,'FLOW_AWAL')-(g(pi,'GROUNDTEST')||0);
      var ak=book+o.terimaFS+o.transferIn-qf-fn(o.transferOut), qq=g(pi,'SOUNDING_QTY');
      $('#ffAw'+pi).textContent=n0(book); $('#ffTf'+pi).textContent=n0(o.terimaFS); $('#ffQf'+pi).textContent=n0(qf); $('#ffAk'+pi).innerHTML='<b>'+n0(ak)+'</b>'; $('#ffDv'+pi).innerHTML=fdev(qq===''?'':qq-ak); book=ak; }); };
  M.querySelectorAll('input[data-p]').forEach(function(x){x.addEventListener('input',calc);}); calc();
  S0.forEach(function(o,pi){ var sn=M.querySelector('[data-p="'+pi+'"][data-f="SOUNDING"]'), qt=M.querySelector('[data-p="'+pi+'"][data-f="SOUNDING_QTY"]'); if(sn&&qt) teraBind(sn,qt,ft.kode,null,calc); });
  $('#ffSave').onclick=function(){
    var recs=S0.map(function(o,pi){ var r={ID:o.id||'',TANGGAL:d,SHIFT:s,PENGISIAN:o.p,FT:ft.kode}, any=false;
      M.querySelectorAll('[data-p="'+pi+'"]').forEach(function(x){r[x.dataset.f]=x.value; if(x.value!=='') any=true;}); return (any||r.ID||FCftPhotoPending(pi))?r:null; }).filter(Boolean);
    var lok=$('#ffLok').value, lokRec=lok!==(S0[0].lokasi||'')?[{TANGGAL:d,SHIFT:s,FT:ft.kode,LOKASI:lok}]:[];
    if(FCftPhotoBusy()){toast('Foto masih diproses, tunggu sebentar lalu tekan Simpan lagi');return;}
    if(!recs.length&&!lokRec.length){toast('Belum ada yang diisi');return;}
    loading(true,'Menyimpan '+ft.kode+'…');
    Promise.all([recs.length?run('apiFuelSave',S.token,'FT',recs):null, lokRec.length?run('apiFuelSave',S.token,'LOKASI',lokRec):null]).then(function(rs){ if(lokRec.length){ S0[0].lokasi=lok; F.init=null; } return FCftPhotoUpload(rs[0],S0).then(function(){return null;},function(e){return e;}); }).then(function(perr){
      loading(false); fuInit().then(pgFtGrid);
      if(perr){ FCftPhotoFail(M,perr); toast('⚠ '+ft.kode+' tersimpan, tetapi foto gagal diunggah',6000); return; }
      closeModal(); toast(ft.kode+' tersimpan'); }).catch(fail);
  };
}

/* ================== SOUNDING FS ================== */
function pgSnd(){
  var list=F.init.maintank||[], code=F.mtCode&&list.indexOf(F.mtCode)>=0?F.mtCode:list[0];
  var rg=F.mtRng||[fuMonth()+'-01',fuToday()];
  $('#page').innerHTML=pageH('Input sounding maintank','','<span class="st-tools">'+
    '<input type="date" id="mA" value="'+rg[0]+'" aria-label="Dari"><span class="mu">–</span>'+
    '<input type="date" id="mB" value="'+rg[1]+'" aria-label="Sampai">'+
    '<select id="mS" class="ft-sel" aria-label="Maintank">'+opt(list,code)+'</select></span>')+
    '<div class="kpis k3" id="mKpi"></div>'+
    '<div class="card tc'+tcCls('snd')+'"><h3><span>'+esc(code)+' · '+fdate(rg[0])+' – '+fdate(rg[1])+'</span><span class="tools">'+tcBtn('snd')+'</span></h3><div class="tbl-wrap u-hnone" id="sTbl"><div class="empty">Memuat…</div></div></div>';
  $('#mS').onchange=function(){F.mtCode=this.value;pgSnd();};
  var ch=function(){var a=$('#mA').value,b=$('#mB').value||a; if(!a) return; if(b<a) b=a; F.mtRng=[a,b]; pgSnd();};
  $('#mA').onchange=ch; $('#mB').onchange=ch;
  F.mtCode=code;
  runC('apiFuelFtRange',S.token,code,rg[0],rg[1]).then(function(R){
    var sl=R.slots, T={v:0,i:0,o:0}, rows='', prevD='';
    sl.forEach(function(o,idx){ var first=o.d!==prevD; prevD=o.d;
      T.v+=fn(o.terimaVendor); T.i+=fn(o.terimaFT); T.o+=fn(o.keluar);
      rows+='<tr class="click'+(first?' ft-first':'')+'" data-i="'+idx+'">'+(first?'<td rowspan="2"><b>'+fdate(o.d)+'</b></td>':'')+
        '<td class="c">'+o.s+'</td><td class="r num">'+n0(o.awal)+'</td><td class="r num">'+fn0(o.terimaVendor||'')+'</td><td class="r num">'+fn0(o.terimaFT||'')+'</td><td class="r num">'+fn0(o.keluar||'')+'</td>'+
        '<td class="r num"><b>'+n0(o.akhir)+'</b></td><td class="r num">'+(o.sounding===''||o.sounding==null?'<span class="mu">-</span>':String(o.sounding).replace('.',','))+'</td><td class="r num">'+fn0(o.qty)+'</td><td class="r">'+fdev(o.dev)+'</td><td class="c">'+(o.dev===''||!o.akhir?'-':fpct(o.dev/o.akhir))+'</td><td>'+esc(o.ket||'')+'</td></tr>'; });
    $('#sTbl').innerHTML='<table class="dense"><thead><tr><th>Tanggal</th><th>Shift</th><th>Stock awal</th><th>Penerimaan vendor</th><th>Transfer in</th><th>Pengeluaran</th><th>Stock akhir</th><th>Sounding</th><th>Qty sounding (L)</th><th>Deviasi</th><th>%</th><th>Keterangan</th></tr></thead><tbody>'+
      (rows||'<tr><td colspan="12" class="empty">Belum ada data</td></tr>')+'</tbody>'+
      (rows?'<tfoot><tr><td colspan="3">TOTAL</td><td class="r num">'+n0(T.v)+'</td><td class="r num">'+n0(T.i)+'</td><td class="r num">'+n0(T.o)+'</td><td colspan="6"></td></tr></tfoot>':'')+'</table>';
    tcOpt($('#sTbl table'),[7,11]);
    var iS=-1, iD=-1; sl.forEach(function(o,i){ if(o.sounding!==''&&o.sounding!=null) iS=i; if(o.terimaVendor||o.terimaFT||o.keluar||(o.sounding!==''&&o.sounding!=null)) iD=i; });
    var lastS=iS<0?null:sl[iS], lastD=iD<0?null:sl[iD], stale=lastS&&iD-iS>=3, sAt=function(o){ return sdate(o.d)+' shift '+o.s; };
    $('#mKpi').innerHTML=kpiU('Stock akhir',lastD?n0(lastD.akhir):'-',lastD?'L':'',lastD?'buku · '+sAt(lastD):'belum ada data')+
      kpiU('Pengeluaran',n0(T.o),'L','masuk: vendor '+n0(T.v)+(T.i?' · transfer in '+n0(T.i):'')+' L')+
      kpiU('Selisih sounding',lastS&&lastS.dev!==''?dev(lastS.dev):'-',lastS&&lastS.dev!==''?'L':'',lastS?(lastS.dev!==''&&lastS.akhir?fpct(lastS.dev/lastS.akhir)+' · ':'')+sAt(lastS)+(stale?' '+chip('Sounding lama','warn'):''):'belum ada sounding',!lastS||stale?'warn':'');
    $('#sTbl').querySelectorAll('tr[data-i]').forEach(function(tr){tr.onclick=function(){ var o=sl[+tr.dataset.i];
      F.snd=[]; F.snd[o.s-1]={fs:[{kode:code,slot:o}]}; sndForm(o.s-1,0,o.d); };});
  }).catch(fail);
}
function sndForm(si,i,d){
  var x=F.snd[si].fs[i], o=x.slot||{akhir:0};
  modal('FORM SOUNDING · '+x.kode,
    '<div class="tf"><div class="tk-info"><span>'+fdate(d)+'</span><span>Shift '+(si+1)+'</span><span>'+esc(x.kode)+'</span></div>'+
    '<div class="tf-sum u-m004"><div><small>Stock awal</small><b>'+n0(o.awal||0)+'</b></div><div><small>Vendor</small><b>'+n0(o.terimaVendor||0)+'</b></div><div><small>Transfer in</small><b>'+n0(o.terimaFT||0)+'</b></div><div><small>Pengeluaran</small><b>'+n0(o.keluar||0)+'</b></div><div><small>Stock akhir</small><b>'+n0(o.akhir)+'</b></div></div>'+
    '<div class="tf-sec"><div class="tf-lb">Sounding aktual</div><div class="tf-g4">'+fldH('sfS','Sounding (cm)',o.sounding,{num:1,ph:'0'})+fldH('sfT','Temp (°C)',o.temp!==undefined&&o.temp!==''?o.temp:(F.lastTemp||''),{num:1,ph:'31'})+fldH('sfQ','Qty aktual (L)',o.qty,{num:1,ph:'0'})+'<div class="tf-qty" id="sfDb"><small>Deviasi</small><b id="sfD">-</b></div></div></div>'+
    '<div class="tf-sec">'+fldH('sfK','Keterangan',o.ket,{ph:'opsional'})+'</div></div>',
    '<button class="btn ghost" data-close>Batal</button><span class="sp"></span><button class="btn" id="sfSave">Simpan</button>');
  var c=function(){var q=num($('#sfQ').value); $('#sfD').innerHTML=q===''?'-':fdev(q-o.akhir); $('#sfDb').classList.toggle('bad',q!==''&&Math.round(q-o.akhir)!==0);}; $('#sfQ').addEventListener('input',c); c(); teraBind($('#sfS'),$('#sfQ'),x.kode,$('#sfT'),c);
  $('#sfSave').onclick=function(){ var rec={ID:o.id||'',TANGGAL:d,SHIFT:si+1,STORAGE:x.kode,SOUNDING:$('#sfS').value,TEMP:$('#sfT').value,QTY:$('#sfQ').value,KETERANGAN:$('#sfK').value}; F.lastTemp=rec.TEMP;
    loading(true,'Menyimpan sounding…'); run('apiFuelSave',S.token,'SOUNDING',[rec]).then(function(){loading(false);closeModal();toast('Sounding '+x.kode+' tersimpan');pgSnd();}).catch(fail); };
}

/* ================== REPORT: DAILY ================== */
function repRows(list,withTr,o){ o=o||{}; var T={awal:0,terima:0,keluar:0,transfer:0,akhir:0,qty:0,dev:0,perDay:0}, h='', nZr=0, od=o.opt?' opt':'';
  list.forEach(function(r,i){ ['awal','terima','keluar','transfer','akhir'].forEach(function(k){T[k]+=Number(r[k])||0;}); if(r.qty!=='') T.qty+=r.qty; if(r.dev!=='') T.dev+=r.dev; if(r.perDay!=='') T.perDay+=r.perDay;
    /* phase 3: a storage with no stock, no movement and no sounding that day is hidden until asked (the row stays for Export and totals) */
    var z=o.zr&&!Number(r.awal)&&!Number(r.terima)&&!Number(r.keluar)&&!Number(r.transfer)&&!Number(r.akhir)&&(r.qty===''||r.qty==null); if(z) nZr++;
    h+='<tr'+(z?' class="zr"':'')+'><td class="c">'+(i+1)+'</td><td><b>'+esc(r.kode)+'</b></td><td class="r num">'+n0(r.awal)+'</td><td class="r num">'+n0(r.terima)+'</td><td class="r num">'+n0(r.keluar)+'</td><td class="r num">'+(withTr?n0(r.transfer):'-')+'</td><td class="r num"><b>'+n0(r.akhir)+'</b></td><td class="r num">'+bfQtyLabel(r.qty,r.qtyDate,r.qtyShift,r.qtyCarried)+'</td><td class="r">'+fdev(r.dev)+'</td><td class="r'+od+'">'+fdev(r.perDay)+'</td><td class="c'+od+'">'+(r.perDay===''||!r.akhir?'-':fpct(Math.abs(r.perDay/r.akhir)))+'</td></tr>'; });
  return {h:h,T:T,nZr:nZr}; }
function repTable(title,list,withTr,o){ o=o||{}; var x=repRows(list,withTr,o), T=x.T, od=o.opt?' opt':'';
  var zl='Tampilkan '+x.nZr+' storage tanpa data';
  return '<div class="card'+(o.opt?' tc'+tcCls(o.opt):'')+(x.nZr?' mv-c':'')+'"><h3>'+(o.opt?'<span>'+title+'</span><span class="tools">'+(o.sub?'<small class="mu">'+o.sub+'</small>':'')+
      (x.nZr?'<button type="button" class="btn ghost sm" data-zr="'+zl+'" data-zr-hide="Sembunyikan storage tanpa data">'+zl+'</button>':'')+tcBtn(o.opt)+'</span>':title)+'</h3><div class="tbl-wrap"><table class="dense"><thead><tr><th>NO</th><th>Unit</th><th>Stock awal</th><th>Penerimaan</th><th>Pengeluaran</th><th>Transfer</th><th>Stock akhir</th><th>Aktual sounding</th><th>Deviasi</th><th class="'+od+'">Deviasi per day</th><th class="'+od+'">%</th></tr></thead><tbody>'+(x.h||'<tr><td colspan="11" class="empty">-</td></tr>')+
    '</tbody><tfoot><tr><td colspan="2">TOTAL</td><td class="r num">'+n0(T.awal)+'</td><td class="r num">'+n0(T.terima)+'</td><td class="r num">'+n0(T.keluar)+'</td><td class="r num">'+(withTr?n0(T.transfer):'-')+'</td><td class="r num">'+n0(T.akhir)+'</td><td class="r num">'+n0(T.qty)+'</td><td class="r">'+dev(T.dev)+'</td><td class="r'+od+'">'+dev(T.perDay)+'</td><td class="c'+od+'">'+(T.akhir?fpct(Math.abs(T.perDay/T.akhir)):'-')+'</td></tr></tfoot></table></div></div>'; }
/* phase 3 report helpers (display only) */
function rpSndChip(c){ /* "Sounding 4/30" chip; the full sentence stays in the title */
  if(!c||!c.sounding) return ''; var x=c.sounding, t=bfSndCtx(c);
  return '<span class="chip '+(x.count&&x.count>=x.total?'ok':'warn')+'" title="'+esc(t)+'">Sounding '+(x.count||0)+'/'+(x.total||0)+(x.carried?' · sebagian terbawa':'')+'</span>'; }
function rpHow(k,html){ return '<details class="mini rp-how" data-keep="how-'+k+'"'+keepOpen('how-'+k)+'><summary>Cara baca angka</summary><div class="rp-how-b">'+html+'</div></details>'; }
function rpPrintBtn(id){ return '<button type="button" class="btn ghost" id="'+id+'">Cetak</button>'; }
/* Cetak laporan dengan kop resmi (BA_LH header/footer di tiap lembar, A4 portrait) — dipakai Daily report & Closing stock.
   Isi diambil dari tampilan yang sedang dibuka (kartu angka + tabel, kolom/baris yang tersembunyi ikut tersembunyi), lalu
   dipecah per baris tabel: kalau tabel lanjut ke lembar berikutnya, judul "(lanjutan)" dan header kolom diulang. Hanya tampilan cetak. */
function rpKopPrint(title,meta,root){
  if(!root) return; var vis=function(e){ return e&&getComputedStyle(e).display!=='none'&&getComputedStyle(e).visibility!=='hidden'; };
  var txt=function(e){ return String(e.innerText||e.textContent||'').replace(/[ \t]+/g,' ').split('\n').map(function(x){return x.trim();}).filter(Boolean); };
  var cellH=function(c,tag,hd){ var L=txt(c), t=L.join(' '), cls=/\br\b/.test(c.className)?'r':/\bc\b/.test(c.className)?'c':'';
    var red=!hd&&/^-\d/.test(t.replace(/\s/g,''))&&/dev/i.test(c.dataset.h||'');
    return '<'+tag+(cls?' class="'+cls+'"':'')+(c.colSpan>1?' colspan="'+c.colSpan+'"':'')+(red?' style="color:#c8352b"':'')+'>'+(L.length>1?esc(L[0])+'<br><small>'+L.slice(1).map(esc).join(' · ')+'</small>':esc(L[0]||''))+'</'+tag+'>'; };
  var CAP=203, pages=[], cur='', used=0, put=function(html,h){ if(cur&&used+h>CAP){ pages.push(cur); cur=''; used=0; } cur+=html; used+=h; };
  put('<h1>'+esc(title)+'</h1>'+(meta?'<div class="mt">'+esc(meta)+'</div>':''),meta?15:10);
  var kp=[].slice.call(root.querySelectorAll('.kpi')).filter(vis);
  if(kp.length) put('<div class="kp">'+kp.map(function(k){ var g=function(q){ var e=k.querySelector(q); return e?txt(e).join(' '):''; };
    var v=k.querySelector('.v'), u=v&&v.querySelector('.u'), ut=u?txt(u).join(''):'', vt=v?txt(v).join(' '):''; if(ut&&vt.slice(-ut.length)===ut) vt=vt.slice(0,-ut.length).trim()+' '+ut;
    return '<div class="k"><b>'+esc(g('.l'))+'</b><span>'+esc(vt)+'</span><i>'+esc(g('.s'))+'</i></div>'; }).join('')+'</div>',Math.ceil(kp.length/4)*19+3);
  [].slice.call(root.querySelectorAll('table')).filter(function(t){ return vis(t)&&t.offsetParent; }).forEach(function(t){
    var card=t.closest('.card'), h3=card&&card.querySelector('h3'), tt=h3?txt(h3.querySelector('span')||h3)[0]||'':'';
    if(!t.querySelector('thead')) tt=tt?tt+' · ringkasan':'Ringkasan';
    var heads=[].slice.call(t.querySelectorAll('thead tr')).map(function(tr){ var ths=[].slice.call(tr.children).filter(vis);
      return '<tr>'+ths.map(function(c){ return cellH(c,'th',1); }).join('')+'</tr>'; }).join('');
    var hn=[].slice.call((t.querySelector('thead tr:last-child')||{children:[]}).children).filter(vis).map(function(c){ return txt(c).join(' '); });
    var row=function(tr){ var cs=[].slice.call(tr.children).filter(vis), i=0, lines=1;
      return {h:0,html:'<tr>'+cs.map(function(c){ c.dataset.h=hn[i]||''; i+=c.colSpan||1; lines=Math.max(lines,txt(c).length); var o=cellH(c,'td'); delete c.dataset.h; return o; }).join('')+'</tr>',lines:lines}; };
    var body=[].slice.call(t.querySelectorAll('tbody tr')).filter(vis).map(row), foot=[].slice.call(t.querySelectorAll('tfoot tr')).filter(vis).map(row);
    if(!body.length&&!foot.length) return;
    var open=function(cont){ return '<div class="tt">'+esc(tt)+(cont?' (lanjutan)':'')+'</div><table><thead>'+heads+'</thead><tbody>'; }, hh=13, rh=function(r){ return 1.8+3.3*r.lines; };
    if(cur&&used+hh+rh(body[0]||foot[0])>CAP){ pages.push(cur); cur=''; used=0; }
    cur+=open(false); used+=hh;
    body.concat(foot).forEach(function(r,ix){ var h=rh(r), isF=ix>=body.length;
      if(used+h>CAP){ cur+='</tbody></table>'; pages.push(cur); cur=open(true); used=hh; }
      cur+=isF?r.html.replace('<tr>','<tr class="tf">'):r.html; used+=h; });
    cur+='</tbody></table>'; used+=3; });
  if(cur||!pages.length) pages.push(cur);
  var now=new Date(), stamp=p2(now.getDate())+'/'+p2(now.getMonth()+1)+'/'+now.getFullYear()+' '+p2(now.getHours())+':'+p2(now.getMinutes());
  var css='h1{font-size:14pt;text-align:center;margin:0 0 1mm;letter-spacing:.3px}.mt{text-align:center;font-size:9pt;color:#444;margin-bottom:3mm}'+
    '.kp{display:grid;grid-template-columns:repeat(4,1fr);gap:2mm;margin-bottom:3mm}.k{border:.25mm solid #bfc6d0;border-radius:1.5mm;padding:1.6mm 2mm}'+
    '.k b{display:block;font-size:7.5pt;color:#123a5f}.k span{display:block;font-size:12pt;font-weight:700;margin:.6mm 0}.k i{display:block;font-style:normal;font-size:6.8pt;color:#555}'+
    '.tt{font-weight:700;color:#123a5f;font-size:9.5pt;margin:2mm 0 1mm}table{width:100%;border-collapse:collapse;font-size:7.4pt;margin-bottom:2mm}'+
    'th,td{border:.2mm solid #c9ced6;padding:.8mm 1.2mm;vertical-align:top}th{background:#eef2f7;text-align:left;font-weight:700}'+
    'td.r,th.r{text-align:right}td.c,th.c{text-align:center}td small{font-size:6.2pt;color:#666}tr.tf td{background:#eef2f7;font-weight:700}';
  var doc=baDoc(esc(title)+(meta?' · '+esc(meta):''),pages,css,function(i,n){ return '<span>FuelCenter PPA Site BIB · '+esc(title)+'</span><span>dicetak '+stamp+' · hal '+(i+1)+'/'+n+'</span>'; });
  var w=window.open('','_blank'); if(!w){ toast('Pop-up diblokir browser'); return; }
  w.document.write(doc); w.document.close(); baPrintWin(w);
}
function pgFDaily(){
  var d=F.dDay||fuToday();
  $('#page').innerHTML=pageH('Daily report','','<span class="st-tools"><span id="dMeta"></span>'+
    '<input type="date" id="dD" value="'+d+'" aria-label="Tanggal">'+rpPrintBtn('dPrint')+'</span>')+
    '<div id="dBody"><div class="empty">Memuat…</div></div>';
  $('#dD').onchange=function(){F.dDay=this.value;pgFDaily();};
  $('#dPrint').onclick=function(){ var m=$('#dMeta'); rpKopPrint('DAILY REPORT','Tanggal '+fdate(d)+(m&&m.innerText.trim()?' · '+m.innerText.trim():''),$('#dBody')); };
  runC('apiFuelDaily',S.token,d).then(function(r){ if(S.page!=='fu-daily') return; var g=r.groups, sum=function(l){return repRows(l,true).T;};
    var all=[['All Fuel Truck',sum(g.FT)],['Maintank Support',sum(g.FS10)],['All Fuel Storage',sum(g.MAINTANK)]];
    var tot={awal:0,terima:0,keluar:0,transfer:0,akhir:0,qty:0,dev:0,perDay:0}; all.forEach(function(x){Object.keys(tot).forEach(function(k){tot[k]+=x[1][k];});});
    var mt=$('#dMeta'); if(mt) mt.innerHTML=rpSndChip(r.context);
    var pctDay=tot.akhir?fpct(Math.abs(tot.perDay/tot.akhir)):'-', sc=(r.context&&r.context.sounding)||{count:0,total:0};
    $('#dBody').innerHTML='<div class="kpis k4">'+
        kpiU('Stock awal',n0(tot.awal),'L','semua storage · awal '+sdate(d))+
        kpiU('Masuk',n0(tot.terima),'L','penerimaan + transfer masuk FT/FS10')+
        kpiU('Keluar',n0(tot.keluar),'L',tot.transfer?'di luar transfer keluar '+n0(tot.transfer)+' L':'pengeluaran semua storage')+
        kpiU('Stock akhir',n0(tot.akhir),'L','aktual '+n0(tot.qty)+' L ('+sc.count+'/'+sc.total+' storage) · deviasi '+dev(tot.dev),Math.round(tot.perDay)?'bad':'',null,
          'Deviasi akumulasi '+n0(tot.dev)+' L; perubahan hari ini '+n0(tot.perDay)+' L ('+pctDay+')')+'</div>'+
      repTable('All Fuel Storage',g.MAINTANK,false,{opt:'dMt',sub:'maintank'})+repTable('All Fuel Truck',g.FT,true,{opt:'dFt',zr:1,sub:'fuel truck'})+repTable('Maintank Support',g.FS10,true,{opt:'dFs',sub:'FS10'})+
      '<div class="card tc'+tcCls('dSum')+'"><h3><span>Summary</span><span class="tools">'+tcBtn('dSum')+'</span></h3><div class="tbl-wrap"><table class="dense"><thead><tr><th></th><th>Stock awal</th><th>Receipt</th><th>Out</th><th>Transfer</th><th>End stock</th><th>Actual</th><th>Deviasi</th><th class="opt">per day</th><th class="opt">%</th></tr></thead><tbody>'+
      all.map(function(x){var T=x[1];return '<tr><td><b>'+esc(x[0])+'</b></td><td class="r num">'+n0(T.awal)+'</td><td class="r num">'+n0(T.terima)+'</td><td class="r num">'+n0(T.keluar)+'</td><td class="r num">'+n0(T.transfer)+'</td><td class="r num">'+n0(T.akhir)+'</td><td class="r num">'+n0(T.qty)+'</td><td class="r">'+dev(T.dev)+'</td><td class="r opt">'+dev(T.perDay)+'</td><td class="c opt">'+(T.akhir?fpct(Math.abs(T.perDay/T.akhir)):'-')+'</td></tr>';}).join('')+
      '</tbody><tfoot><tr><td>TOTAL</td><td class="r num">'+n0(tot.awal)+'</td><td class="r num">'+n0(tot.terima)+'</td><td class="r num">'+n0(tot.keluar)+'</td><td class="r num">'+n0(tot.transfer)+'</td><td class="r num">'+n0(tot.akhir)+'</td><td class="r num">'+n0(tot.qty)+'</td><td class="r">'+dev(tot.dev)+'</td><td class="r opt">'+dev(tot.perDay)+'</td><td class="c opt">'+(tot.akhir?fpct(Math.abs(tot.dev/tot.akhir)):'-')+'</td></tr></tfoot></table></div></div>';
  }).catch(fail);
}

/*RD_START*/
/* ================== DASHBOARD TANGKI ===========   Masuk per maintank (scope periode) + sisa kosong (scope sekarang) dari
   GET /api/reports/tangki via RPC apiTangkiDash, pola apiRecvDash.
   Semua angka dari server; frontend tidak menghitung ulang stock/sisa/persen.
   Kapasitas belum resmi: server mengirim kapasitas/sisaKosong/persenTerisi null,
   tampil "belum resmi" tanpa angka, persen, dan bar. Bar kuning >=85%, merah
   >=95% atau sisa kosong <=0, lebar di-clamp 100%. */
var TG={data:null,loading:false,error:null,seq:0};
function tgState(){
  if(!F.tgState){ var r=tgPresetRange('month'); F.tgState={preset:'month',from:r[0],to:r[1],shift:''}; }   // phase 3: opens on "Bulan ini"
  return F.tgState;
}
function tgAddDays(k,n){ var d=new Date(k+'T00:00:00Z'); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10); }
function tgPresetRange(p){
  var today=fuToday();
  if(p==='yesterday'){ var y=tgAddDays(today,-1); return [y,y]; }
  if(p==='7d') return [tgAddDays(today,-6),today];
  if(p==='month') return [fuMonth()+'-01',today];
  return [today,today];
}
function tgShortDate(k){
  if(!k) return '-';
  var b=['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
  return Number(k.slice(8,10))+' '+b[Number(k.slice(5,7))-1]+' '+k.slice(0,4);
}
function tgPeriodeLabel(st){
  var base={today:'hari ini',yesterday:'kemarin','7d':'7 hari',month:'bulan ini'}[st.preset];
  if(!base) base=tgShortDate(st.from)+' – '+tgShortDate(st.to);
  return base+(st.shift?' · shift '+st.shift:'');
}
function tgGeneratedAt(s){
  var m=/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(String(s||''));
  return m?tgShortDate(m[1])+' '+m[2]+' WITA':String(s||'-');
}
function tgNum(v){ return v==null||!isFinite(v)?'-':n0(v); }
function tgLit(v){ return v==null||!isFinite(v)?'-':n0(v)+' L'; }
function tgPct(v){ return v==null||!isFinite(v)?'-':Number(v).toFixed(1).replace('.',',')+'%'; }
function tgBadge(code,t){
  var snd=t.sounding, lab=null, cls='warn';
  if(code==='kapasitas_belum_resmi') lab='kapasitas belum resmi';
  else if(code==='sounding_kuning') lab=snd?('sounding '+tgShortDate(snd.tanggal)+' shift '+snd.shift):'sounding agak basi';
  else if(code==='sounding_merah'){ lab='sounding basi'; cls='bad'; }
  else if(code==='sounding_belum_ada') lab='sounding belum ada';
  else if(code==='selisih_besar') lab='selisih sounding-buku besar';
  else if(code==='melebihi_kapasitas'){ lab='stok acuan melebihi kapasitas — perlu dicek'; cls='bad'; }
  else if(code==='stock_buku_melebihi_kapasitas'){ lab='stok administrasi melebihi kapasitas — perlu dicek'; cls='bad'; }
  else if(/negatif/.test(code)){ lab=String(code).replace(/_/g,' '); cls='bad'; }
  else if(code==='acuan_stock_awal'||code==='acuan_dari_stock_awal'){
    lab='acuan dari stock awal'+(t.acuanTanggal?' '+tgShortDate(t.acuanTanggal):''); cls='info';
  }
  else if(code==='sisa_perkiraan'||code==='sounding_shift_berjalan'){ lab='sisa kosong perkiraan'; cls='info'; }
  else { lab=String(code).replace(/_/g,' '); if(/merah|bad/.test(code)) cls='bad'; }
  return chip(lab,cls);
}
function tgCard(t,st){
  /* phase 3: one gauge per maintank. Same fields as before; stock acuan/buku and the sounding sentence go under "Rincian". */
  var per=t.peringatan||[], resmi=!!t.kapasitasResmi;
  var perkiraan=per.indexOf('sisa_perkiraan')>=0||per.indexOf('sounding_shift_berjalan')>=0||
    per.indexOf('sounding_kuning')>=0||per.indexOf('sounding_merah')>=0;
  var sisa=!resmi?'<span class="mu">belum resmi</span>':t.sisaKosong==null?'<span class="mu">sounding belum ada</span>':
    '<span'+(t.sisaKosong<=0?' class="t-bad"':'')+'>'+n0(t.sisaKosong)+' L</span>'+(perkiraan?' <small class="mu">(perkiraan)</small>':'');
  var p=resmi&&t.persenTerisi!=null&&isFinite(t.persenTerisi)?Number(t.persenTerisi):null;
  var tone=p==null?'':(t.sisaKosong!=null&&t.sisaKosong<=0)||p>=95?'bad':p>=85?'warn':'';
  var snd=t.sounding
    ? 'Sounding '+tgShortDate(t.sounding.tanggal)+' shift '+esc(t.sounding.shift)+' (diasumsikan akhir shift)<br>'+
      tgLit(t.sounding.qty)+(t.sounding.umurSlot!=null?' · umur '+t.sounding.umurSlot+' slot':'')
    : 'Sounding belum ada';
  var selisihRow=per.indexOf('selisih_besar')>=0&&t.selisih!=null
    ? '<div><span>Selisih sounding-buku</span><b>'+n0(t.selisih)+' L</b></div>' : '';
  var more='<details data-keep="tg-'+esc(t.kode)+'"'+keepOpen('tg-'+t.kode)+'><summary>Rincian</summary><div class="g-rows">'+
      '<div><span>Stok acuan (administrasi + selisih sounding)</span><b>'+tgLit(t.stockAcuan)+'</b></div>'+
      '<div><span>Stok administrasi</span><b>'+tgLit(t.stockBuku)+'</b></div>'+selisihRow+
      (p!=null?'<div><span>Kapasitas resmi</span><b>'+tgLit(t.kapasitas)+'</b></div>':'')+snMore(t.sensor)+
    '</div><div class="g-snd">'+snd+'</div></details>';
  /* tone here means "too full" (the dash gauges mean "too low"), so the chip says it in words */
  return uiGauge({name:t.kode,p:p,tone:tone,label:p==null?'—':tgPct(p)+'<small>terisi</small>',
    chips:(tone&&per.indexOf('melebihi_kapasitas')<0?chip('Terlalu penuh',tone):'')+per.map(function(c){return tgBadge(c,t);}).join('')+snChips(t.sensor),
    rows:[['Masuk '+esc(tgPeriodeLabel(st)),n0(t.masuk||0)+' L · '+n0(t.ritase||0)+' rit'],['Sisa kosong',sisa]].concat(t.masukNonPo?[['Masuk Non-PO','+ '+n0(t.masukNonPo)+' L']]:[]).concat(snRows(t.sensor)),
    more:more});
}
function tgTable(list,st){
  /* same 14 columns in the same order; secondary ones carry .opt (hidden until "Kolom lengkap", still exported) */
  var o=' class="r opt"';
  var head='<th>Maintank</th><th class="r">Masuk vendor (periode)</th><th class="r">Ritase (periode)</th>'+
    '<th'+o+'>Masuk Non-PO (periode)</th><th'+o+'>Transfer masuk (periode)</th><th'+o+'>Terima lain (periode)</th>'+
    '<th'+o+'>Keluar (periode)</th><th'+o+'>Stok aktual sounding terakhir (sekarang)</th><th'+o+'>Stok administrasi (sekarang)</th>'+
    '<th'+o+'>Selisih aktual − administrasi (saat sounding)</th><th class="r">Stok acuan (sekarang)</th><th class="r">Kapasitas (sekarang)</th>'+
    '<th class="r">Sisa kosong (sekarang)</th><th class="r">Terisi (sekarang)</th>';
  var od=' class="r num opt"';
  var rows=list.map(function(t){
    var snd=t.sounding
      ? tgLit(t.sounding.qty)+'<br><small class="mu">'+tgShortDate(t.sounding.tanggal)+' shift '+esc(t.sounding.shift)+
        (t.sounding.umurSlot!=null?' · '+t.sounding.umurSlot+' slot':'')+'</small>'
      : 'belum ada';
    var kap=t.kapasitasResmi?tgLit(t.kapasitas):'default, belum resmi';
    var sisa=!t.kapasitasResmi?'belum resmi':(t.sisaKosong==null?'sounding belum ada':tgLit(t.sisaKosong));
    return '<tr><td><b>'+esc(t.kode)+'</b></td>'+
      '<td class="r num">'+tgNum(t.masuk)+'</td><td class="r num">'+tgNum(t.ritase)+'</td>'+
      '<td'+od+'>'+tgNum(t.masukNonPo)+'</td><td'+od+'>'+tgNum(t.transferMasuk)+'</td>'+
      '<td'+od+'>'+tgNum(t.terimaLain)+'</td><td'+od+'>'+tgNum(t.keluar)+'</td>'+
      '<td'+od+'>'+snd+'</td><td'+od+'>'+tgNum(t.stockBuku)+'</td>'+
      '<td'+od+'>'+tgNum(t.selisih)+'</td><td class="r num">'+tgNum(t.stockAcuan)+'</td>'+
      '<td class="r num">'+kap+'</td><td class="r num">'+sisa+'</td><td class="r num">'+tgPct(t.persenTerisi)+'</td></tr>';
  }).join('');
  return '<div class="card tc'+tcCls('tg')+'"><h3><span>Rincian per maintank</span><span class="tools"><small class="mu">periode '+
    esc(tgPeriodeLabel(st))+' · '+esc(st.from)+' s/d '+esc(st.to)+'</small>'+tcBtn('tg')+'</span></h3>'+
    '<div class="tbl-wrap"><table><thead><tr>'+head+'</tr></thead><tbody>'+rows+'</tbody></table></div></div>';
}
function tgMeta(){
  var m=$('#tgMeta'); if(!m) return;
  m.textContent=TG.loading?'Memuat data tangki…':
    TG.error?'Data tangki gagal dimuat.':
    '';
}
function tgRenderBody(){
  var body=$('#tgBody'); if(!body) return;
  var st=tgState(), D=TG.data;
  if(TG.loading&&!D){
    body.innerHTML='<div class="card"><div class="empty rd-skel" role="status">Memuat data tangki…</div></div>';
    return;
  }
  if(TG.error){
    body.innerHTML='<div class="card" role="alert">'+uiEmpty('Data tangki gagal dimuat',esc(TG.error),'<button type="button" class="btn" id="tgRetry">Coba lagi</button>')+'</div>';
    var r=$('#tgRetry'); if(r) r.onclick=function(){ tgLoad(true); };
    return;
  }
  if(!D) return;
  var list=D.tangki||[];
  if(!list.length){ body.innerHTML='<div class="card">'+uiEmpty('Belum ada maintank aktif','Aktifkan maintank di master storage.')+'</div>'; return; }
  var K={m:0,r:0,sk:0,skN:0,sa:0,kp:0,chk:0};
  list.forEach(function(t){ K.m+=Number(t.masuk)||0; K.r+=Number(t.ritase)||0;
    if(t.kapasitasResmi&&t.sisaKosong!=null){ K.sk+=Number(t.sisaKosong)||0; K.skN++; }
    if(t.kapasitasResmi&&t.kapasitas&&t.stockAcuan!=null&&isFinite(t.stockAcuan)){ K.sa+=Number(t.stockAcuan); K.kp+=Number(t.kapasitas); }
    if((t.peringatan||[]).length||(t.sensor&&(t.sensor.offline||t.sensor.beda))) K.chk++; });
  var kp='<div class="kpis k4">'+
    kpiU('Masuk',n0(K.m),'L',n0(K.r)+' ritase · '+esc(tgPeriodeLabel(st)))+
    kpiU('Sisa kosong sekarang',K.skN?n0(K.sk):'-',K.skN?'L':'',K.skN+' dari '+list.length+' maintank terhitung')+
    kpiU('Terisi total',K.kp?tgPct(K.sa/K.kp*100):'-','',K.kp?'stock acuan '+n0(K.sa)+' dari '+n0(K.kp)+' L':'kapasitas belum resmi')+
    kpiU('Perlu dicek',String(K.chk),'tangki',K.chk?'ada catatan sounding / kapasitas / sensor':'semua tangki tanpa catatan',K.chk?'warn':'ok')+'</div>';
  /* Penerima lapangan juga melihat Monitoring Intank 3D sensor live di atas
     Posisi per maintank (izin Ocep 29 Des); tampilan receiver lain tidak diubah.
     Field sensor dibaca apa adanya dari respons tangki (per tangki atau daftar
     intank/sensor), kapasitas dari kapasitas resmi tangki yang sama. */
  var intankH=tgFieldReceiver()&&typeof FCintankHTML==='function'
    ? FCintankHTML(list.map(function(t){ return Object.assign({},t,{cap:t.kapasitas||t.cap||0}); }),D) : '';
  body.innerHTML=kp+(tgFieldReceiver()?'':tgRecvBlock(D.penerimaan,tgPeriodeLabel(st)))+intankH+'<div class="sec-l">Posisi per maintank</div>'+
    '<div class="gauges">'+list.map(function(t){return tgCard(t,st);}).join('')+'</div>'+
    tgTable(list,st);
}
function tgLoad(keep,silent){
  var st=tgState(), seq=++TG.seq;
  if(!keep) TG.data=null;
  TG.loading=true; TG.error=null; tgMeta(); tgRenderBody();
  return run('apiTangkiDash',S.token,{from:st.from,to:st.to,shift:st.shift})
    .then(function(d){
      if(seq!==TG.seq) return;
      TG.loading=false; TG.data=d;
      if(S.page!=='fu-tangki') return;
      tgMeta(); tgRenderBody();
    })
    .catch(function(e){
      if(seq!==TG.seq) return;
      TG.loading=false;
      if(silent&&TG.data) return;   // refresh live gagal: data lama tetap tampil
      TG.error=(e&&e.message)||String(e);
      if(S.page!=='fu-tangki') return;
      tgMeta(); tgRenderBody();
    });
}
function pgTangki(){
  if(S.mode==='RECEIVING'&&!tgFieldReceiver()){
    $('#page').innerHTML=pageH('Dashboard Tangki','Mode Receiving khusus penerima lapangan.')+
      '<div class="card"><div class="empty" role="alert">Akun ini bukan penerima lapangan.'+
      '<br>Login ulang dengan Mode General.</div></div>';
    return;
  }
  var st=tgState(), field=tgFieldReceiver();
  var presets=[['today','Hari ini'],['yesterday','Kemarin'],['7d','7 hari'],['month','Bulan ini']];
  var lim=field?' min="'+tgAddDays(fuToday(),-30)+'" max="'+fuToday()+'"':'';
  $('#page').innerHTML=FCrcvTabs('fu-tangki')+
    pageH(field?'Dashboard':'Dashboard Tangki','',
      (!field&&tgBolehClosing()?'<button type="button" class="btn" id="tgClose">Stok akhir shift</button> ':'')+(field?'<button type="button" class="btn" id="tgClosingStock">Closing Stock</button> ':'')+((field||lapBolehGeneral())?'<button type="button" class="btn acc" id="tgLaporan">Laporan</button> ':'')+'<button type="button" class="btn ghost" id="tgReload">Muat ulang</button>')+
    uiFilter({aria:'Filter dashboard tangki',
      presets:'<div class="seg rd-presets" role="group" aria-label="Preset rentang tanggal">'+presets.map(function(p){
        return '<button type="button" data-tg-preset="'+p[0]+'" class="'+(st.preset===p[0]?'on':'')+'" aria-pressed="'+(st.preset===p[0])+'">'+p[1]+'</button>';
      }).join('')+'</div>',
      fields:[uiFld('Dari','<input type="date" id="tgFrom" value="'+st.from+'"'+lim+'>'),uiFld('Sampai','<input type="date" id="tgTo" value="'+st.to+'"'+lim+'>'),
        uiFld('Shift','<select id="tgShift"><option value="">Semua shift</option>'+
          '<option value="1"'+(st.shift==='1'?' selected':'')+'>Shift 1</option>'+
          '<option value="2"'+(st.shift==='2'?' selected':'')+'>Shift 2</option></select>')],
      metaId:'tgMeta'})+(typeof FCtandonDashboardHtml==='function'?FCtandonDashboardHtml():'')+
    '<div id="tgBody"></div>'+(field?'<div class="sec-l">Ringkasan penerimaan</div><div id="rsBody"><div class="empty">Memuat…</div></div>':'');
  if(typeof FCtandonAktifBind==='function') FCtandonAktifBind();
  $('#tgReload').onclick=function(){ tgLoad(true); };
  var lp=$('#tgLaporan'); if(lp) lp.onclick=lapRcvOpen;
  var cs=$('#tgClosingStock'); if(cs) cs.onclick=function(){ goPage('fu-closing'); };
  if($('#tgClose')) $('#tgClose').onclick=function(){ tgClosingForm(function(){ tgLoad(true); }); };
  $('#page').querySelectorAll('[data-tg-preset]').forEach(function(b){
    b.onclick=function(){
      var r=tgPresetRange(b.dataset.tgPreset);
      st.preset=b.dataset.tgPreset; st.from=r[0]; st.to=r[1]; TG.data=null; pgTangki();
    };
  });
  var dateCh=function(){
    var a=$('#tgFrom').value, b=$('#tgTo').value||a; if(!a) return; if(b<a) b=a;
    st.from=a; st.to=b; st.preset='custom'; TG.data=null; pgTangki();
  };
  $('#tgFrom').onchange=dateCh; $('#tgTo').onchange=dateCh;
  $('#tgShift').onchange=function(){ st.shift=this.value; TG.data=null; pgTangki(); };
  tgMeta(); tgRenderBody(); tgLoad(true);
  if(field&&typeof FCrsEmbed==='function') FCrsEmbed(st.from,st.to);
}

/* ---- Rekap penerimaan periode (total, per transportir, per jalur) dari blok "penerimaan" GET /api/reports/tangki.
   Semua tandon ikut (bukan hanya maintank aktif); volume = qty flow. Dipakai Dashboard Tangki dan halaman penerimaan lapangan. */
function tgRecvList(title,list,tot){
  var rows=(list||[]).map(function(x){ var p=tot.volume?x.volume/tot.volume*100:null;
    return '<tr><td><b>'+esc(x.label)+'</b></td><td class="r num">'+n0(x.volume)+'</td><td class="r num">'+n0(x.ritase)+'</td><td class="r num">'+tgPct(p)+'</td></tr>'; }).join('');
  return '<div class="card"><h3>'+esc(title)+'</h3><div class="tbl-wrap"><table class="dense"><thead><tr><th>'+esc(title.replace(/^Per /,''))+'</th><th class="r">Volume (L)</th><th class="r">Ritase</th><th class="r">Porsi</th></tr></thead><tbody>'+
    (rows||'<tr><td colspan="4" class="empty">Belum ada penerimaan</td></tr>')+'</tbody>'+
    (rows?'<tfoot><tr><td>TOTAL</td><td class="r num">'+n0(tot.volume)+'</td><td class="r num">'+n0(tot.ritase)+'</td><td></td></tr></tfoot>':'')+'</table></div></div>';
}
function tgRecvBlock(P,label){
  if(!P||!P.total) return '';
  var T=P.total;
  return '<div class="sec-l">Rekap penerimaan</div>'+
    '<div class="kpis k3">'+kpiU('Total penerimaan',n0(T.volume),'L',n0(T.ritase)+' ritase · '+esc(label))+
      kpiU('Transportir',String((P.perTransportir||[]).length),'',(P.perTransportir||[]).slice(0,3).map(function(x){return esc(x.label)+' '+n0(x.volume)+' L';}).join(' · ')||'belum ada')+
      kpiU('Jalur',String((P.perJalur||[]).length),'',(P.perJalur||[]).slice(0,3).map(function(x){return esc(x.label)+' '+n0(x.volume)+' L';}).join(' · ')||'belum ada')+'</div>'+
    '<div class="tg-rk">'+tgRecvList('Per transportir',P.perTransportir,T)+tgRecvList('Per jalur',P.perJalur,T)+'</div>';
}

/* ---- Closing maintank: stok akhir shift (sounding) oleh penerima lapangan / ADMIN-SCM-GL Mode General.
   POST /api/closing (fs_soundings, sama dengan Input sounding). Liter dihitung server dari tabel tera;
   qty manual hanya dipakai bila tera belum ada. Penerima lapangan: shift sekarang atau shift sebelumnya saja. */
function tgBolehClosing(){ return tgFieldReceiver()||(S.mode==='GENERAL'&&S.user&&['ADMIN','SCM','GL'].indexOf(S.user.role)>=0); }
/* Laporan penerimaan (modal penerima) juga untuk admin/SCM/GL mode GENERAL: bisa pilih tanggal/shift lama lalu simpan PNG. Akun penerima tidak berubah. */
/* Klik Laporan tidak boleh mati diam-diam di akun penerima: fungsi laporan
   gagal dimuat / error saat membuka = toast jelas, bukan tombol tak bereaksi. */
function lapRcvOpen(){
  if(typeof FCrcvLaporan!=='function'){ toast('⚠ Laporan belum termuat. Muat ulang halaman lalu coba lagi.',5000); return; }
  try{ FCrcvLaporan(); }catch(e){ fail(e); }
}
function lapBolehGeneral(){ return S.mode==='GENERAL'&&!!S.user&&(['ADMIN','SCM','GL'].indexOf(String(roleAsli()||S.user.role||'').toUpperCase())>=0||isGlUser()); }
function tgClosingForm(after){
  loading(true,'Memuat closing maintank…');
  run('apiClosingInfo',S.token).then(function(I){
    loading(false);
    var sl=[I.slots.now,I.slots.prev], mt=I.maintank||[];
    if(!mt.length){ toast('Belum ada maintank aktif.',4000); return; }
    var slLab=function(s,i){ return tgShortDate(s.tanggal)+' · shift '+s.shift+(i===0?' (sekarang)':' (sebelumnya)'); };
    var done=(I.rows||[]).map(function(r){ return '<tr><td>'+esc(tgShortDate(r.tanggal))+' S'+esc(r.shift)+'</td><td><b>'+esc(r.storage)+'</b></td><td class="r num">'+String(r.sounding==null?'-':r.sounding).replace('.',',')+'</td><td class="r num">'+tgLit(r.qty)+'</td><td>'+esc(r.updated_by_name||r.created_by_name||'')+'</td></tr>'; }).join('');
    modal('STOK MAINTANK AKHIR SHIFT',
      '<div class="tf"><div class="tf-sec"><div class="tf-g2">'+
        '<div class="field"><label for="clSl">Shift</label><select id="clSl">'+sl.map(function(s,i){return '<option value="'+i+'">'+esc(slLab(s,i))+'</option>';}).join('')+'</select></div>'+
        '<div class="field"><label for="clMt">Maintank</label><select id="clMt">'+opt(mt,mt[0])+'</select></div></div></div>'+
      '<div class="tf-sec"><div class="tf-lb">Sounding akhir shift</div><div class="tf-g3">'+fldH('clS','Sounding (cm)','',{num:1,ph:'0'})+fldH('clT','Temp (°C)',F.lastTemp||'',{num:1,ph:'31'})+fldH('clQ','Qty (L) manual','',{num:1,ph:'otomatis dari tera'})+'</div>'+
        '<div class="hint">Liter dihitung otomatis dari tabel tera. Isi Qty manual hanya bila tabel tera maintank belum ada.</div></div>'+
      '<div class="tf-sec">'+fldH('clK','Keterangan','',{ph:'opsional'})+'</div>'+
      '<div class="tf-sec"><div class="tf-lb">Sudah diisi</div><div class="tbl-wrap"><table class="dense"><thead><tr><th>Shift</th><th>Maintank</th><th class="r">Sounding</th><th class="r">Qty</th><th>Oleh</th></tr></thead><tbody>'+
        (done||'<tr><td colspan="5" class="empty">Belum ada closing di dua shift ini</td></tr>')+'</tbody></table></div></div></div>',
      '<button class="btn ghost" data-close>Batal</button><span class="sp"></span><button class="btn" id="clSave">Simpan</button>');
    $('#modalRoot .modal').classList.add('m-sm');
    var fill=function(){ var s=sl[+$('#clSl').value], m=$('#clMt').value, hit=(I.rows||[]).filter(function(r){return r.storage===m&&r.tanggal===s.tanggal&&Number(r.shift)===Number(s.shift);})[0];
      $('#clS').value=hit&&hit.sounding!=null?hit.sounding:''; $('#clK').value=hit&&hit.keterangan?hit.keterangan:''; if(hit&&hit.temp!=null) $('#clT').value=hit.temp; $('#clQ').value=''; };
    $('#clSl').onchange=fill; $('#clMt').onchange=fill; fill();
    $('#clSave').onclick=function(){
      var b=this, s=sl[+$('#clSl').value];
      if(num($('#clS').value)===''){ toast('Isi sounding (cm).',3500); return; }
      var rec={storage:$('#clMt').value,tanggal:s.tanggal,shift:s.shift,sounding:num($('#clS').value),temp:num($('#clT').value),qty:num($('#clQ').value),keterangan:$('#clK').value};
      F.lastTemp=$('#clT').value; b.disabled=true;
      run('apiClosingSave',S.token,rec).then(function(x){
        closeModal();
        toast('Closing '+rec.storage+' tersimpan: '+n0(x.saved.qty)+' L'+(x.qty_sumber==='manual'?' (manual)':'')+(x.selisih!=null?' · selisih buku '+(x.selisih>0?'+':'')+n0(x.selisih)+' L':''),6000);
        if(after) after(x);
      }).catch(function(e){ b.disabled=false; fail(e); });
    };
  }).catch(fail);
}

/* ================== DASHBOARD PENERIMAAN ===========   Agregat penerimaan + kualitas dari GET /api/reports/penerimaan.
   Volume selalu qty_flow; persen deviasi utama tertimbang volume.
   Alert berlabel scope: "pada rentang terpilih" vs "kondisi saat ini". */
var RD={data:null,loading:false,devMetric:'pct'};
function rdPct(v,d){ return v==null||!isFinite(v)?'-':Number(v).toFixed(d==null?1:d).replace('.',',')+'%'; }
function rdSigned(v){ return v==null?'-':(v>0?'+':'')+n0(v)+' L'; }
function rdDay(s){ return s?fdate(s):'-'; }
function rdState(){
  if(!F.rdState){
    var today=fuToday();
    F.rdState={preset:'month',from:fuMonth()+'-01',to:today,transportir:'',jalur:'',storage:'',po:'',shift:''};
  }
  return F.rdState;
}
function rdPresetRange(p){
  var today=fuToday(), d=new Date(today+'T00:00:00Z');
  var fmt=function(x){ return x.toISOString().slice(0,10); };
  var back=function(n){ var x=new Date(d); x.setUTCDate(x.getUTCDate()-n); return fmt(x); };
  if(p==='today') return [today,today];
  if(p==='7d') return [back(6),today];
  if(p==='30d') return [back(29),today];
  return [fuMonth()+'-01',today];
}
function rdDrill(term,from,to){
  var st=rdState();
  F.recvRng=[from||st.from,to||st.to];
  F.recvQ=term||'';
  goPage('fu-recv');
}
function rdTable(head,rows,empty){
  return '<div class="tbl-wrap"><table class="dense rd-t"><thead><tr>'+head+'</tr></thead><tbody>'+
    (rows||'<tr><td colspan="12" class="empty">'+esc(empty||'Belum ada data pada rentang ini')+'</td></tr>')+'</tbody></table></div>';
}
function pgRecvDash(){
  var st=rdState(), D=RD.data;
  var optList=function(key,allLabel){
    var vals=(D&&D.meta.options[key])||[];
    if(st[key]&&vals.indexOf(st[key])<0) vals=[st[key]].concat(vals);
    return '<option value="">'+allLabel+'</option>'+vals.map(function(v){
      return '<option value="'+esc(v)+'"'+(v===st[key]?' selected':'')+'>'+esc(v)+'</option>';
    }).join('');
  };
  var presets=[['today','Hari ini'],['7d','7 hari'],['month','Bulan ini'],['30d','30 hari']];
  var chips=[];
  [['transportir','Transportir'],['jalur','Jalur'],['storage','Tandon'],['po','PO'],['shift','Shift']].forEach(function(x){
    if(st[x[0]]) chips.push('<button type="button" class="rd-chip" data-rd-clear="'+x[0]+'" aria-label="Hapus filter '+x[1]+'">'+x[1]+': '+esc(st[x[0]])+' ×</button>');
  });
  var metaLine=D?'':'Memuat ringkasan penerimaan…';
  var sel=function(id,key,all){ return '<select id="'+id+'">'+optList(key,all)+'</select>'; };
  var nMore=['transportir','jalur','storage','po','shift'].filter(function(k){ return st[k]; }).length;
  $('#page').innerHTML=
    pageH('Dashboard Penerimaan','',
      '<button type="button" class="btn ghost" id="rdReload">Muat ulang</button><button type="button" class="btn acc" id="rdExport">Export Excel</button>')+
    uiFilter({aria:'Filter dashboard penerimaan',
      presets:'<div class="seg rd-presets" role="group" aria-label="Preset rentang tanggal">'+presets.map(function(p){
        return '<button type="button" data-rd-preset="'+p[0]+'" class="'+(st.preset===p[0]?'on':'')+'" aria-pressed="'+(st.preset===p[0])+'">'+p[1]+'</button>';
      }).join('')+'</div>',
      fields:[uiFld('Dari','<input type="date" id="rdFrom" value="'+st.from+'">'),uiFld('Sampai','<input type="date" id="rdTo" value="'+st.to+'">')],
      more:[uiFld('Transportir',sel('rdTransportir','transportir','Semua transportir')),uiFld('Jalur',sel('rdJalur','jalur','Semua jalur')),
        uiFld('Tandon',sel('rdStorage','storage','Semua tandon')),uiFld('PO',sel('rdPo','po','Semua PO')),
        uiFld('Shift','<select id="rdShift"><option value="">Semua shift</option>'+
          '<option value="1"'+(st.shift==='1'?' selected':'')+'>Shift 1</option><option value="2"'+(st.shift==='2'?' selected':'')+'>Shift 2</option></select>')],
      moreN:nMore,moreKey:'rdMore',
      tools:'<button type="button" class="btn ghost" id="rdReset">Reset</button>',
      chips:chips.length?'<div class="rd-chips" aria-label="Filter aktif">'+chips.join('')+'</div>':'',
      meta:esc(metaLine)})+
    '<div id="rdBody">'+(RD.loading?'<div class="card"><div class="empty rd-skel" role="status">Memuat data penerimaan…</div></div>':'')+'</div>';

  var reload=function(){ rdLoad(); };
  $('#rdReload').onclick=reload;
  $('#page').querySelectorAll('[data-rd-preset]').forEach(function(b){
    b.onclick=function(){ var r=rdPresetRange(b.dataset.rdPreset); st.preset=b.dataset.rdPreset; st.from=r[0]; st.to=r[1]; pgRecvDash(); rdLoad(); };
  });
  var dateCh=function(){
    var a=$('#rdFrom').value,b=$('#rdTo').value||a; if(!a) return; if(b<a) b=a;
    st.from=a; st.to=b; st.preset='custom'; pgRecvDash(); rdLoad();
  };
  $('#rdFrom').onchange=dateCh; $('#rdTo').onchange=dateCh;
  [['rdTransportir','transportir'],['rdJalur','jalur'],['rdStorage','storage'],['rdPo','po'],['rdShift','shift']].forEach(function(x){
    $('#'+x[0]).onchange=function(){ st[x[1]]=this.value; pgRecvDash(); rdLoad(); };
  });
  $('#rdReset').onclick=function(){
    var r=rdPresetRange('month');
    F.rdState={preset:'month',from:r[0],to:r[1],transportir:'',jalur:'',storage:'',po:'',shift:''};
    pgRecvDash(); rdLoad();
  };
  $('#page').querySelectorAll('[data-rd-clear]').forEach(function(b){
    b.onclick=function(){ st[b.dataset.rdClear]=''; pgRecvDash(); rdLoad(); };
  });
  var exBtn=$('#rdExport'); if(exBtn) exBtn.onclick=rdExport;
  
  if(D&&!RD.loading) rdRender(D);
  else if(!RD.loading) rdLoad();
}
function rdLoad(){
  var st=rdState(); RD.loading=true;
  var body=$('#rdBody');
  if(body&&!RD.data) body.innerHTML='<div class="card"><div class="empty rd-skel" role="status">Memuat data penerimaan…</div></div>';
  run('apiRecvDash',S.token,{from:st.from,to:st.to,transportir:st.transportir,jalur:st.jalur,storage:st.storage,po:st.po,shift:st.shift})
    .then(function(d){
      RD.loading=false; RD.data=d;
      if(S.page!=='fu-recv-dash') return;
      pgRecvDash();
    })
    .catch(function(e){
      RD.loading=false;
      if(S.page!=='fu-recv-dash') return;
      var b=$('#rdBody');
      if(b) b.innerHTML='<div class="card" role="alert">'+uiEmpty('Data gagal dimuat',esc(e.message||e),'<button type="button" class="btn" id="rdRetry">Coba lagi</button>')+'</div>';
      var r=$('#rdRetry'); if(r) r.onclick=rdLoad;
    });
}
function rdAnalysis(D){
  if(D.analisis) return D.analisis;
  return {perbandingan:{dari:'',sampai:'',sekarang:D.kpi.rentang,sebelumnya:D.kpi.sebelumnya,
      volumeDelta:D.kpi.rentang.volume-D.kpi.sebelumnya.volume,volumeDeltaPct:D.kpi.deltaVolumePct,
      ritaseDelta:D.kpi.rentang.ritase-D.kpi.sebelumnya.ritase,ritaseDeltaPct:D.kpi.deltaRitasePct,
      devActualDelta:D.kpi.rentang.devActual-D.kpi.sebelumnya.devActual,devActualPctPoint:null,
      merahActualPctPoint:null,adaPembanding:D.kpi.sebelumnya.ritase>0},
    vendorSebelumnya:[],vendorShift:[],perShift:D.operasional.perShift||[],
    harianShift:D.tren.map(function(d){return {tanggal:d.tanggal,shifts:[{shift:'1',ritase:d.ritase,volume:d.volume,devActual:d.devActual,devActualPct:d.devActualPct,merahActual:d.merahActual,merahActualPct:d.merahActualPct}]};})};
}
function rdDelta(v,pct,unit){
  if(pct==null||!isFinite(pct)) return 'belum ada pembanding';
  return (v>0?'▲ +':v<0?'▼ ':'')+n0(v)+' '+unit+' ('+rdPct(pct)+')';
}
function rdPoint(v){
  if(v==null||!isFinite(v)) return 'belum ada pembanding';
  return (v>0?'+':'')+Number(v).toFixed(2).replace('.',',')+' poin %';
}
function rdCompareHtml(D){
  var A=rdAnalysis(D), C=A.perbandingan;
  if(!C.adaPembanding) return '<div class="rd-compare"><div><small>Perbandingan periode</small><b>Belum ada pembanding</b><span>Periode sebelumnya belum ada ritase.</span></div></div>';
  return '<div class="rd-compare" aria-label="Perbandingan dengan periode sebelumnya">'+
    '<div><small>Total flowmeter vs periode sebelumnya</small><b>'+esc(rdDelta(C.volumeDelta,C.volumeDeltaPct,'L'))+'</b><span>'+rdDay(C.dari)+' – '+rdDay(C.sampai)+' · '+n0(C.sebelumnya.volume)+' L</span></div>'+
    '<div><small>Ritase vs periode sebelumnya</small><b>'+esc(rdDelta(C.ritaseDelta,C.ritaseDeltaPct,'ritase'))+'</b><span>Sebelumnya '+C.sebelumnya.ritase+' ritase</span></div>'+
    '<div><small>Selisih pengukuran vs sebelumnya</small><b>'+rdSigned(C.devActualDelta)+'</b><span>'+esc(rdPoint(C.devActualPctPoint))+' tertimbang volume</span></div>'+
    '<div><small>Ritase &gt; toleransi vs sebelumnya</small><b>'+esc(rdPoint(C.merahActualPctPoint))+'</b><span>Baca bersama % volume.</span></div>'+
  '</div>';
}
function rdVendorColor(i){ return 'ch-s'+(i%5+1); }   // phase 3: a token class (was a fixed hex list)
function rdHeatClass(cell){
  if(!cell||!cell.ritase) return 'heat-none';
  var p=Math.abs(cell.devActualPct||0);
  return p>0.30?'heat-bad':p>0.10?'heat-warn':'heat-ok';
}
function rdCellHtml(cell){
  if(!cell||!cell.ritase) return '<span class="rd-cell-main">Tidak ada ritase</span><span class="rd-cell-sub">0 L</span>';
  return '<span class="rd-cell-main">'+rdSigned(Math.round(cell.devActual))+' · '+rdPct(cell.devActualPct,2)+'</span>'+
    '<span class="rd-cell-sub">'+cell.ritase+' ritase · '+cell.merahActual+' di atas toleransi ('+rdPct(cell.merahActualPct)+') · '+n0(cell.volume)+' L</span>';
}
function rdDeviationFocus(D,o){
  o=o||{};
  var A=rdAnalysis(D);
  var shifts=(A.perShift||[]).map(function(r){return String(r.shift);}).sort(function(a,b){return a.localeCompare(b,'id',{numeric:true});});
  if(!shifts.length) shifts=['1','2'];
  var lookup={};
  (A.vendorShift||[]).forEach(function(r){lookup[r.transportir+'|'+r.shift]=r;});
  var shiftCards=(A.perShift||[]).map(function(r){
    return '<div><small>Shift '+esc(r.shift)+'</small><b>'+rdSigned(Math.round(r.devActual))+'</b><span>'+rdPct(r.devActualPct,2)+' tertimbang volume · '+r.merahActual+' dari '+r.ritase+' ritase di atas toleransi ('+rdPct(r.merahActualPct)+') · '+n0(r.volume)+' L</span></div>';
  }).join('');
  var head='<th>Vendor</th>'+shifts.map(function(s){return '<th>Shift '+esc(s)+'</th>';}).join('')+'<th>Total vendor</th>';
  var rows=D.transportir.map(function(v){
    return '<tr><td><button type="button" class="btn ghost sm" data-rd-vendor-filter="'+esc(v.label)+'"><b>'+esc(v.label)+'</b></button><span class="rd-cell-sub">'+v.ritase+' ritase · '+n0(v.volume)+' L</span></td>'+
      shifts.map(function(s){var c=lookup[v.label+'|'+s];return '<td class="'+rdHeatClass(c)+'">'+rdCellHtml(c)+'</td>';}).join('')+
      '<td class="'+rdHeatClass(v)+'">'+rdCellHtml(v)+'</td></tr>';
  }).join('');
  return '<div class="card"><h3><span>Perbandingan selisih pengukuran</span><small class="mu">liter · % volume · ritase &gt; toleransi</small></h3><div class="ds-pad">'+
    '<div class="rd-mini">'+(shiftCards||'<div><small>Shift</small><b>-</b><span>Belum ada data</span></div>')+'</div>'+
    '<h4 class="rd-subh">Matriks vendor × shift</h4></div>'+
    '<div class="tbl-wrap"><table class="dense rd-heat rd-matrix"><thead><tr>'+head+'</tr></thead><tbody>'+
    (rows||'<tr><td colspan="6" class="empty">Belum ada data pada rentang ini</td></tr>')+'</tbody></table></div>'+
    '<p class="rd-note rd-pad">Lihat juga jumlah ritase. Ritase sedikit = persen kurang mewakili.</p></div>';
}
function rdCompact(v){
  v=Number(v||0);
  if(Math.abs(v)>=1000000) return (v/1000000).toFixed(1).replace('.',',')+' jt';
  if(Math.abs(v)>=1000) return Math.round(v/1000)+' rb';
  return n0(v);
}
function rdDailyChart(D){
  var days=D.tren, avg=D.kpi.rataPerHariKalender||0;
  var W=Math.max(720,days.length*56+84), H=320, L=68,R=18,T=30,B=52, iw=W-L-R, ih=H-T-B;
  var mx=Math.max.apply(null,[1,avg].concat(days.map(function(d){return d.volume;})))*1.15;
  var y=function(v){return T+ih-(v/mx)*ih;};
  var step=iw/Math.max(days.length,1), bw=Math.max(8,Math.min(38,step*0.62));
  var o='';
  for(var g=0;g<=4;g++){var gv=mx*g/4,gy=y(gv);
    o+='<line class="grid" x1="'+L+'" x2="'+(W-R)+'" y1="'+gy+'" y2="'+gy+'"/><text x="'+(L-8)+'" y="'+(gy+4)+'" text-anchor="end" font-size="11">'+rdCompact(gv)+'</text>';}
  days.forEach(function(d,i){
    var cx=L+i*step+step/2, yy=y(d.volume), hh=T+ih-yy;
    o+='<rect class="bar ch-s1" tabindex="0" role="button" data-rd-day="'+d.tanggal+'" aria-label="Lihat penerimaan '+rdDay(d.tanggal)+', '+n0(d.volume)+' liter" x="'+(cx-bw/2)+'" y="'+yy+'" width="'+bw+'" height="'+Math.max(hh,1)+'" rx="3"><title>'+rdDay(d.tanggal)+': '+n0(d.volume)+' L · '+d.ritase+' ritase</title></rect>';
    if(days.length<=31) o+='<text x="'+cx+'" y="'+(yy-6)+'" text-anchor="middle" font-size="10" font-weight="650">'+rdCompact(d.volume)+'</text>';
    o+='<text x="'+cx+'" y="'+(H-28)+'" text-anchor="middle" font-size="11">'+d.tanggal.slice(8,10)+'/'+d.tanggal.slice(5,7)+'</text>';
  });
  if(avg>0) o+='<line class="avg" x1="'+L+'" x2="'+(W-R)+'" y1="'+y(avg)+'" y2="'+y(avg)+'"/><text x="'+(W-R)+'" y="'+(y(avg)-7)+'" text-anchor="end" font-size="11" font-weight="700">Rata-rata kalender '+n0(avg)+' L/hari</text>';
  o+='<line class="axis" x1="'+L+'" x2="'+(W-R)+'" y1="'+(T+ih)+'" y2="'+(T+ih)+'"/>';
  return '<div class="rd-legend"><span><i class="ch-s1"></i>Total flowmeter harian</span><span><i class="ch-s3"></i>Garis rata-rata kalender</span></div>'+
    '<div class="rd-chart-scroll"><svg class="rd-chart" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Grafik batang total penerimaan flowmeter tiap hari dengan garis rata-rata">'+o+'</svg></div>';
}
function rdDailyFocus(D,o){   // o.noChart: the table half only
  o=o||{};
  var A=rdAnalysis(D), byDay={};
  (A.harianShift||[]).forEach(function(d){byDay[d.tanggal]=d.shifts;});
  var rows=D.tren.map(function(d){
    var sh=byDay[d.tanggal]||[];
    var s1=sh.filter(function(x){return String(x.shift)==='1';})[0], s2=sh.filter(function(x){return String(x.shift)==='2';})[0];
    return '<tr class="clk" data-rd-day="'+d.tanggal+'" tabindex="0" aria-label="Lihat penerimaan '+rdDay(d.tanggal)+'"><td>'+rdDay(d.tanggal)+'</td>'+
      '<td class="r num"><b>'+n0(d.volume)+'</b></td><td class="r num">'+d.ritase+'</td>'+
      '<td class="r num">'+(s1?n0(s1.volume):'-')+'</td><td class="r num">'+(s2?n0(s2.volume):'-')+'</td>'+
      '<td class="r">'+fdev(Math.round(d.devActual))+'</td><td class="r num">'+rdPct(d.devActualPct,2)+'</td>'+
      '<td class="r num">'+d.merahActual+' ('+rdPct(d.merahActualPct)+')</td></tr>';
  }).join('');
  return '<div class="card"><h3><span>Flowmeter harian</span></h3>'+(o.noChart?'':'<div class="ds-pad">'+rdDailyChart(D)+'</div>')+
    rdTable('<th>Tanggal</th><th class="r">Total flowmeter (L)</th><th class="r">Ritase</th><th class="r">Shift 1 (L)</th><th class="r">Shift 2 (L)</th><th class="r">Selisih ukur (L)</th><th class="r">Selisih %</th><th class="r">&gt; 0,30%</th>',rows)+'</div>';
}
function rdDeviationChart(D){
  var A=rdAnalysis(D), metric=RD.devMetric||'pct';
  var shifts=[];
  (A.harianShift||[]).forEach(function(d){d.shifts.forEach(function(s){if(shifts.indexOf(String(s.shift))<0)shifts.push(String(s.shift));});});
  shifts.sort(function(a,b){return a.localeCompare(b,'id',{numeric:true});});
  if(!shifts.length) shifts=['1','2'];
  var val=function(c){return !c||!c.ritase?null:(metric==='pct'?c.devActualPct:c.devActual);};
  var vals=[];
  (A.harianShift||[]).forEach(function(d){d.shifts.forEach(function(s){var v=val(s);if(v!=null)vals.push(Math.abs(v));});});
  var mx=Math.max.apply(null,[metric==='pct'?0.5:100].concat(vals))*1.18;
  var W=Math.max(760,(A.harianShift||[]).length*72+92), H=360,L=72,R=22,T=34,B=54,iw=W-L-R,ih=H-T-B,zero=T+ih/2;
  var y=function(v){return zero-(v/mx)*(ih/2);};
  var step=iw/Math.max((A.harianShift||[]).length,1), groupW=Math.min(52,step*0.72), bw=groupW/shifts.length;
  var colors=['ch-s1','ch-s2','ch-s4'], o='';
  [-1,-0.5,0,0.5,1].forEach(function(fr){var gv=mx*fr,gy=y(gv);
    o+='<line class="'+(fr===0?'axis':'grid')+'" x1="'+L+'" x2="'+(W-R)+'" y1="'+gy+'" y2="'+gy+'"/><text x="'+(L-8)+'" y="'+(gy+4)+'" text-anchor="end" font-size="11">'+(metric==='pct'?gv.toFixed(2).replace('.',',')+'%':rdCompact(gv))+'</text>';});
  if(metric==='pct'){
    [0.30,-0.30].forEach(function(tv){o+='<line class="tol" x1="'+L+'" x2="'+(W-R)+'" y1="'+y(tv)+'" y2="'+y(tv)+'"/><text x="'+(W-R)+'" y="'+(y(tv)-5)+'" text-anchor="end" font-size="11" font-weight="700">Toleransi '+(tv>0?'+':'')+tv.toFixed(2).replace('.',',')+'%</text>';});
  }
  (A.harianShift||[]).forEach(function(d,i){
    var cx=L+i*step+step/2;
    shifts.forEach(function(sh,si){
      var c=d.shifts.filter(function(x){return String(x.shift)===sh;})[0], v=val(c);
      if(v==null) return;
      var yy=Math.min(zero,y(v)), hh=Math.max(2,Math.abs(y(v)-zero));
      o+='<rect tabindex="0" role="button" data-rd-day="'+d.tanggal+'" aria-label="Lihat penerimaan '+rdDay(d.tanggal)+' shift '+esc(sh)+'" x="'+(cx-groupW/2+si*bw+1)+'" y="'+yy+'" width="'+Math.max(4,bw-2)+'" height="'+hh+'" rx="2" class="bar '+colors[si%colors.length]+'"><title>'+rdDay(d.tanggal)+' · Shift '+esc(sh)+': '+rdSigned(Math.round(c.devActual))+' · '+rdPct(c.devActualPct,2)+' · '+c.merahActual+' dari '+c.ritase+' ritase di atas toleransi</title></rect>';
      if((A.harianShift||[]).length<=14) o+='<text x="'+(cx-groupW/2+si*bw+bw/2)+'" y="'+(v>=0?yy-5:yy+hh+14)+'" text-anchor="middle" font-size="10" font-weight="650">'+(metric==='pct'?rdPct(v,2):rdCompact(v))+'</text>';
    });
    o+='<text x="'+cx+'" y="'+(H-28)+'" text-anchor="middle" font-size="11">'+d.tanggal.slice(8,10)+'/'+d.tanggal.slice(5,7)+'</text>';
  });
  return '<div class="rd-legend">'+shifts.map(function(s,i){return '<span><i class="'+colors[i%colors.length]+'"></i>Shift '+esc(s)+'</span>';}).join('')+
    (metric==='pct'?'<span><i class="ch-sbad"></i>Garis toleransi ±0,30%</span>':'')+'</div>'+
    '<div class="rd-chart-scroll"><svg class="rd-chart" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Grafik batang berkelompok selisih pengukuran per shift per hari">'+o+'</svg></div>';
}
function rdShiftDayFocus(D,o){   // o.noNote
  o=o||{};
  var A=rdAnalysis(D), metric=RD.devMetric||'pct';
  var shifts=[];
  (A.harianShift||[]).forEach(function(d){d.shifts.forEach(function(s){if(shifts.indexOf(String(s.shift))<0)shifts.push(String(s.shift));});});
  shifts.sort(function(a,b){return a.localeCompare(b,'id',{numeric:true});});
  var rows=(A.harianShift||[]).map(function(d){
    var tot=D.tren.filter(function(x){return x.tanggal===d.tanggal;})[0];
    return '<tr class="clk" data-rd-day="'+d.tanggal+'" tabindex="0"><td><b>'+rdDay(d.tanggal)+'</b><span class="rd-cell-sub">'+(tot?tot.ritase:0)+' ritase · '+(tot?n0(tot.volume):0)+' L</span></td>'+
      shifts.map(function(sh){var c=d.shifts.filter(function(x){return String(x.shift)===sh;})[0];
        return '<td class="'+rdHeatClass(c)+'">'+rdCellHtml(c)+'</td>';}).join('')+
      '<td class="'+rdHeatClass(tot)+'">'+rdCellHtml(tot)+'</td></tr>';
  }).join('');
  return '<div class="card"><h3><span>Selisih pengukuran shift × hari</span><span class="rd-toggle" role="group" aria-label="Satuan grafik deviasi">'+
      '<button type="button" data-rd-dev-metric="pct" class="'+(metric==='pct'?'on':'')+'" aria-pressed="'+(metric==='pct')+'">Persen %</button>'+
      '<button type="button" data-rd-dev-metric="liter" class="'+(metric==='liter'?'on':'')+'" aria-pressed="'+(metric==='liter')+'">Liter</button></span></h3>'+
    '<div class="ds-pad">'+rdDeviationChart(D)+
    (o.noNote?'':'<p class="rd-note">Batang ke atas = selisih plus, ke bawah = minus.</p>')+'</div>'+
    '<div class="tbl-wrap"><table class="dense rd-heat"><thead><tr><th>Tanggal</th>'+shifts.map(function(s){return '<th>Shift '+esc(s)+'</th>';}).join('')+'<th>Total hari</th></tr></thead><tbody>'+
    (rows||'<tr><td colspan="5" class="empty">Belum ada data pada rentang ini</td></tr>')+'</tbody></table></div></div>';
}
function rdMetricData(D){
  if(D.analisis&&D.analisis.metrikHarian) return D.analisis.metrikHarian;
  var rows=D.tren.map(function(d){return {tanggal:d.tanggal,ritase:d.ritase,qtyFlow:d.volume,
    devActual:d.devActual,lostPct:d.devActualPct,devDo:d.devDo,devDoPct:d.devDoPct,
    merahActual:d.merahActual,merahDo:d.merahDo};});
  var R=D.kpi.rentang, active=rows.filter(function(d){return d.ritase>0;});
  var meanPct=function(k){var xs=active.map(function(d){return d[k];}).filter(function(v){return v!=null&&isFinite(v);});
    return xs.length?xs.reduce(function(a,v){return a+v;},0)/xs.length:null;};
  return {rows:rows,ringkasan:{ritase:R.ritase,hariKalender:rows.length,hariAktif:active.length,
    qtyFlow:R.volume,qtyFlowRataPerHariKalender:rows.length?R.volume/rows.length:null,
    qtyFlowRataPerHariAktif:active.length?R.volume/active.length:null,
    devActual:R.devActual,devActualRataPerHariKalender:rows.length?R.devActual/rows.length:null,
    lostPct:R.devActualPct,lostPctRataHarianAktif:meanPct('lostPct'),
    devDo:R.devDo,devDoRataPerHariKalender:rows.length?R.devDo/rows.length:null,
    devDoPct:R.devDoPct,devDoPctRataHarianAktif:meanPct('devDoPct')}};
}
function rdMetricSegments(rows,x,y,key){
  var out='',run=[];
  var flush=function(){
    if(run.length>1) out+='<polyline class="'+(key==='devActual'||key==='lostPct'?'line-actual':'line-do')+'" points="'+
      run.map(function(p){return p[0].toFixed(1)+','+p[1].toFixed(1);}).join(' ')+'"/>';
    run=[];
  };
  rows.forEach(function(d,i){
    var v=d.ritase?d[key]:null;
    if(v==null||!isFinite(v)) flush(); else run.push([x(i),y(v)]);
  });
  flush();
  return out;
}
function rdMetricLiterChart(D){
  var M=rdMetricData(D), rows=M.rows;
  var W=Math.max(760,rows.length*64+144),H=360,L=72,R=76,T=38,B=54,iw=W-L-R,ih=H-T-B;
  var qtyMax=Math.max.apply(null,[1].concat(rows.map(function(d){return d.qtyFlow;})))*1.15;
  var devVals=[];
  rows.forEach(function(d){if(d.ritase){devVals.push(Math.abs(d.devActual),Math.abs(d.devDo));}});
  var devMax=Math.max.apply(null,[100].concat(devVals))*1.18;
  var step=iw/Math.max(rows.length,1),bw=Math.max(8,Math.min(38,step*0.58));
  var x=function(i){return L+i*step+step/2;};
  var yQty=function(v){return T+ih-(v/qtyMax)*ih;};
  var zero=T+ih/2, yDev=function(v){return zero-(v/devMax)*(ih/2);};
  var o='<text class="rd-axis-label" x="'+L+'" y="20">Qty flow (L)</text>'+
    '<text class="rd-axis-label" x="'+(W-R)+'" y="20" text-anchor="end">Dev. actual / Dev. DO (L)</text>';
  for(var g=0;g<=4;g++){
    var qv=qtyMax*g/4,gy=yQty(qv);
    o+='<line class="grid" x1="'+L+'" x2="'+(W-R)+'" y1="'+gy+'" y2="'+gy+'"/>'+
      '<text x="'+(L-8)+'" y="'+(gy+4)+'" text-anchor="end" font-size="11">'+rdCompact(qv)+'</text>';
  }
  [-1,0,1].forEach(function(fr){
    var dv=devMax*fr,dy=yDev(dv);
    o+='<line class="'+(fr===0?'zero':'grid')+'" x1="'+L+'" x2="'+(W-R)+'" y1="'+dy+'" y2="'+dy+'"/>'+
      '<text x="'+(W-R+8)+'" y="'+(dy+4)+'" font-size="11">'+rdCompact(dv)+'</text>';
  });
  rows.forEach(function(d,i){
    var cx=x(i),yy=yQty(d.qtyFlow),hh=T+ih-yy;
    o+='<rect class="bar ch-s1" tabindex="0" role="button" data-rd-day="'+d.tanggal+'" aria-label="Lihat penerimaan '+rdDay(d.tanggal)+', Qty flow '+n0(d.qtyFlow)+' liter" x="'+(cx-bw/2)+'" y="'+yy+'" width="'+bw+'" height="'+Math.max(hh,1)+'" rx="3"><title>'+rdDay(d.tanggal)+' · Qty flow '+n0(d.qtyFlow)+' L · Dev. actual '+rdSigned(d.devActual==null?null:Math.round(d.devActual))+' · Lost '+rdPct(d.lostPct,2)+' · Dev. DO '+rdSigned(d.devDo==null?null:Math.round(d.devDo))+' · Dev. DO '+rdPct(d.devDoPct,2)+'</title></rect>';
    o+='<text x="'+cx+'" y="'+(H-28)+'" text-anchor="middle" font-size="11">'+d.tanggal.slice(8,10)+'/'+d.tanggal.slice(5,7)+'</text>';
  });
  o+=rdMetricSegments(rows,x,yDev,'devActual')+rdMetricSegments(rows,x,yDev,'devDo');
  rows.forEach(function(d,i){
    if(!d.ritase) return;
    [['devActual','ch-s3','Dev. actual',d.devActual,d.lostPct],['devDo','ch-s4','Dev. DO',d.devDo,d.devDoPct]].forEach(function(z){ if(z[3]==null) return;
      o+='<circle class="point '+z[1]+'" tabindex="0" role="button" data-rd-day="'+d.tanggal+'" aria-label="Lihat penerimaan '+rdDay(d.tanggal)+', '+z[2]+' '+rdSigned(Math.round(z[3]))+'" cx="'+x(i)+'" cy="'+yDev(z[3])+'" r="4.5"><title>'+rdDay(d.tanggal)+' · '+z[2]+' '+rdSigned(Math.round(z[3]))+' · '+(z[0]==='devActual'?'Lost ':'Dev. DO ')+rdPct(z[4],2)+' · Qty flow '+n0(d.qtyFlow)+' L</title></circle>';
    });
  });
  o+='<line class="axis" x1="'+L+'" x2="'+(W-R)+'" y1="'+(T+ih)+'" y2="'+(T+ih)+'"/>';
  return '<div class="rd-legend"><span><i class="ch-s1"></i>Qty flow</span>'+
    '<span><i class="ch-s3"></i>Dev. actual (L)</span><span><i class="ch-s4"></i>Dev. DO (L)</span></div>'+
    '<div class="rd-chart-scroll"><svg class="rd-chart" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Grafik gabungan batang Qty flow harian dan garis Dev. actual serta Dev. DO dalam liter">'+o+'</svg></div>';
}
function rdMetricPctChart(D){
  var M=rdMetricData(D), rows=M.rows;
  var W=Math.max(760,rows.length*64+144),H=330,L=72,R=34,T=34,B=54,iw=W-L-R,ih=H-T-B;
  var vals=[];
  rows.forEach(function(d){if(d.ritase){if(d.lostPct!=null)vals.push(Math.abs(d.lostPct));if(d.devDoPct!=null)vals.push(Math.abs(d.devDoPct));}});
  var mx=Math.max.apply(null,[0.5].concat(vals))*1.18;
  var step=iw/Math.max(rows.length,1),x=function(i){return L+i*step+step/2;};
  var zero=T+ih/2,y=function(v){return zero-(v/mx)*(ih/2);},o='';
  [-1,-0.5,0,0.5,1].forEach(function(fr){
    var gv=mx*fr,gy=y(gv);
    o+='<line class="'+(fr===0?'zero':'grid')+'" x1="'+L+'" x2="'+(W-R)+'" y1="'+gy+'" y2="'+gy+'"/>'+
      '<text x="'+(L-8)+'" y="'+(gy+4)+'" text-anchor="end" font-size="11">'+gv.toFixed(2).replace('.',',')+'%</text>';
  });
  [0.30,-0.30].forEach(function(tv){
    o+='<line class="tol" x1="'+L+'" x2="'+(W-R)+'" y1="'+y(tv)+'" y2="'+y(tv)+'"/>'+
      '<text x="'+(W-R)+'" y="'+(y(tv)-5)+'" text-anchor="end" font-size="11" font-weight="700">Toleransi '+(tv>0?'+':'')+tv.toFixed(2).replace('.',',')+'%</text>';
  });
  o+=rdMetricSegments(rows,x,y,'lostPct')+rdMetricSegments(rows,x,y,'devDoPct');
  rows.forEach(function(d,i){
    if(d.ritase){
      [['lostPct','ch-s3','Lost %',d.devActual],['devDoPct','ch-s4','Dev. DO %',d.devDo]].forEach(function(z){
        var v=d[z[0]]; if(v==null||!isFinite(v)) return;
        o+='<circle class="point '+z[1]+'" tabindex="0" role="button" data-rd-day="'+d.tanggal+'" aria-label="Lihat penerimaan '+rdDay(d.tanggal)+', '+z[2]+' '+rdPct(v,2)+'" cx="'+x(i)+'" cy="'+y(v)+'" r="4.5"><title>'+rdDay(d.tanggal)+' · '+z[2]+' '+rdPct(v,2)+' · '+rdSigned(Math.round(z[3]))+' · Qty flow '+n0(d.qtyFlow)+' L</title></circle>';
        if(rows.length<=14) o+='<text x="'+x(i)+'" y="'+(y(v)+(v>=0?-9:17))+'" text-anchor="middle" font-size="10" font-weight="650">'+rdPct(v,2)+'</text>';
      });
    }
    o+='<text x="'+x(i)+'" y="'+(H-28)+'" text-anchor="middle" font-size="11">'+d.tanggal.slice(8,10)+'/'+d.tanggal.slice(5,7)+'</text>';
  });
  return '<div class="rd-legend"><span><i class="ch-s3"></i>Lost %</span>'+
    '<span><i class="ch-s4"></i>Dev. DO %</span><span><i class="ch-sbad"></i>Toleransi ±0,30%</span></div>'+
    '<div class="rd-chart-scroll"><svg class="rd-chart" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Grafik garis Lost persen dan Dev. DO persen harian dengan toleransi plus minus 0,30 persen">'+o+'</svg></div>';
}
function rdMetricFocus(D,o){
  o=o||{};
  var M=rdMetricData(D),S=M.ringkasan;
  var summary='<div class="rd-mini rd-metric-summary">'+
    '<div><small>Total Qty flow</small><b>'+n0(S.qtyFlow)+' L</b><span>rata-rata '+(S.qtyFlowRataPerHariKalender==null?'-':n0(S.qtyFlowRataPerHariKalender)+' L/hari kalender')+' · '+(S.qtyFlowRataPerHariAktif==null?'-':n0(S.qtyFlowRataPerHariAktif)+' L/hari aktif')+'</span></div>'+
    '<div><small>Dev. actual</small><b>'+rdSigned(S.devActual==null?null:Math.round(S.devActual))+'</b><span>rata-rata '+(S.devActualRataPerHariKalender==null?'-':rdSigned(Math.round(S.devActualRataPerHariKalender))+'/hari kalender')+'</span></div>'+
    '<div><small>Lost %</small><b>'+rdPct(S.lostPct,2)+'</b><span>tertimbang volume · rata-rata harian aktif '+rdPct(S.lostPctRataHarianAktif,2)+'</span></div>'+
    '<div><small>Dev. DO</small><b>'+rdSigned(S.devDo==null?null:Math.round(S.devDo))+'</b><span>rata-rata '+(S.devDoRataPerHariKalender==null?'-':rdSigned(Math.round(S.devDoRataPerHariKalender))+'/hari kalender')+'</div>'+
    '<div><small>Dev. DO %</small><b>'+rdPct(S.devDoPct,2)+'</b><span>tertimbang volume · rata-rata harian aktif '+rdPct(S.devDoPctRataHarianAktif,2)+'</span></div>'+
  '</div>';
  var rows=M.rows.map(function(d){
    return '<tr class="clk" data-rd-day="'+d.tanggal+'" tabindex="0" aria-label="Lihat penerimaan '+rdDay(d.tanggal)+'"><td><b>'+rdDay(d.tanggal)+'</b></td>'+
      '<td class="r num">'+d.ritase+'</td><td class="r num"><b>'+n0(d.qtyFlow)+'</b></td>'+
      '<td class="r">'+(d.ritase?fdev(Math.round(d.devActual)):'-')+'</td><td class="r num">'+(d.ritase?rdPct(d.lostPct,2):'-')+'</td>'+
      '<td class="r">'+(d.ritase?fdev(Math.round(d.devDo)):'-')+'</td><td class="r num">'+(d.ritase?rdPct(d.devDoPct,2):'-')+'</td></tr>';
  }).join('');
  return '<div class="card"><h3><span>Metrik deviasi dan Qty flow harian</span><small class="mu">'+rdDay(D.meta.from)+' – '+rdDay(D.meta.to)+' · '+S.ritase+' ritase · '+S.hariAktif+' hari aktif</small></h3><div class="ds-pad">'+
    summary+
    '<h4 class="rd-subh">Qty flow dengan Dev. actual dan Dev. DO (liter)</h4>'+rdMetricLiterChart(D)+
    '<p class="rd-note">Batang = sumbu kiri, garis deviasi = sumbu kanan. Klik batang/titik untuk transaksi hari itu.</p>'+
    '<h4 class="rd-subh">Lost % vs Dev. DO %</h4>'+rdMetricPctChart(D)+
    '<p class="rd-note">Persen harian tertimbang volume. Angka persisnya di tabel bawah.</p></div>'+
    rdTable('<th>Tanggal</th><th class="r">Ritase</th><th class="r">Qty flow (L)</th><th class="r">Dev. actual (L)</th><th class="r">Lost %</th><th class="r">Dev. DO (L)</th><th class="r">Dev. DO %</th>',rows)+'</div>';
}
function rdVendorStack(D){
  var total=D.kpi.rentang.volume;
  var stack=D.transportir.length?'<div class="rd-stack" role="group" aria-label="Proporsi total penerimaan per vendor">'+
    D.transportir.map(function(r,i){
      var w=total?Math.max(0,r.volume/total*100):0;
      return '<button type="button" data-rd-vendor-filter="'+esc(r.label)+'" class="'+rdVendorColor(i)+'" style="width:'+w.toFixed(2)+'%" title="Filter '+esc(r.label)+': '+n0(r.volume)+' L ('+rdPct(r.sharePct)+')"><span>'+esc(r.label)+' '+rdPct(r.sharePct)+'</span></button>';
    }).join('')+'</div>':uiEmpty('Belum ada penerimaan pada rentang ini','');
  return uiCC('Proporsi volume per vendor',n0(total)+' L · klik segmen untuk memfilter dashboard','',stack);
}
function rdVendorTable(D){
  var A=rdAnalysis(D), prev={}, o=' class="r num opt"';
  (A.vendorSebelumnya||[]).forEach(function(r){prev[r.transportir]=r;});
  var rows=D.transportir.map(function(r,i){
    var p=prev[r.label], dv=p?r.volume-p.volume:null, dp=p&&p.volume?dv/p.volume*100:null;
    return '<tr><td><span class="rd-legend u-m0"><i class="'+rdVendorColor(i)+'"></i></span><button type="button" class="btn ghost sm" data-rd-vendor-filter="'+esc(r.label)+'" title="Filter dashboard ke vendor ini"><b>'+esc(r.label)+'</b></button></td>'+
      '<td class="r num"><b>'+n0(r.volume)+'</b></td><td class="r num">'+rdPct(r.sharePct)+'</td><td class="r num">'+r.ritase+'</td>'+
      '<td'+o+'>'+(r.rataPerRitase==null?'-':n0(r.rataPerRitase))+'</td>'+
      '<td'+o+'>'+(p?n0(p.volume):'-')+'</td><td'+o+'>'+(p?esc(rdDelta(dv,dp,'L')):'belum ada pembanding')+'</td>'+
      '<td class="r">'+fdev(Math.round(r.devActual))+'</td><td class="r num">'+rdPct(r.devActualPct,2)+'</td>'+
      '<td class="r num">'+r.merahActual+' ('+rdPct(r.merahActualPct)+')</td>'+
      '<td class="rd-row-actions"><button type="button" class="btn ghost sm" data-rd-term="'+esc(r.label==='(kosong)'?'':r.label)+'">Transaksi</button></td></tr>';
  }).join('');
  var oh=' class="r opt"';
  return '<div class="card tc'+tcCls('rdv')+'"><h3><span>Rekap per transportir</span><span class="tools"><small class="mu">'+n0(D.kpi.rentang.volume)+' L · '+D.kpi.rentang.ritase+' ritase</small>'+tcBtn('rdv')+'</span></h3>'+
    rdTable('<th>Vendor</th><th class="r">Total flowmeter (L)</th><th class="r">Share</th><th class="r">Ritase</th><th'+oh+'>Rata/ritase (L)</th><th'+oh+'>Periode sebelumnya (L)</th><th'+oh+'>Perubahan</th><th class="r">Selisih ukur (L)</th><th class="r">Selisih %</th><th class="r">&gt; 0,30%</th><th></th>',rows)+'</div>';
}
function rdDailyTable(D){
  /* the table half of rdDailyFocus (same card title, so its Export keeps its name) */
  return rdDailyFocus(D,{noChart:1});
}

/* 4 highlight Dashboard Penerimaan (2026-12-27, sesuai mockup Joseph):
   Tren Selisih, Selisih per PO, Selisih per Jalur, Selisih per Transportir.
   Tanpa ritase, approval, dan total yang sudah ada di Dashboard General.
   Tren = |% selisih| sekarang vs periode sebelumnya sama panjang. */
function rdTrenLabel(now,prev){
  if(now==null||!isFinite(now)||prev==null||!isFinite(prev)) return {t:'belum ada pembanding',cls:'mu',a:''};
  var d=Math.abs(now)-Math.abs(prev);
  if(d<-0.02) return {t:'membaik',cls:'pos',a:'↑'};
  if(d>0.02) return {t:'memburuk',cls:'neg',a:'↓'};
  return {t:'stabil',cls:'mu',a:'–'};
}
function rdWorst(rows){
  var xs=(rows||[]).filter(function(r){ return r.volume>0&&r.devActualPct!=null&&isFinite(r.devActualPct); });
  xs.sort(function(a,b){ return a.devActualPct-b.devActualPct; });
  return xs.length?xs[0]:null;
}
function rdPrevMap(rows,key){
  var m={}; (rows||[]).forEach(function(r){ m[r[key]]=r; }); return m;
}
function rdMiniBars(rows,worst,short){
  var xs=(rows||[]).filter(function(r){ return r.volume>0&&r.devActualPct!=null; });
  if(!xs.length) return '';
  var mx=Math.max.apply(null,[0.01].concat(xs.map(function(r){return Math.abs(r.devActualPct);})));
  return '<span class="rd-hl-bars" aria-hidden="true">'+xs.map(function(r){
    var h=Math.max(6,Math.round(Math.abs(r.devActualPct)/mx*34));
    return '<span class="rd-hl-bar'+(worst&&r.label===worst.label?' bad':'')+'"><i style="height:'+h+'px"></i><small>'+esc(short?short(r.label):r.label)+'</small></span>';
  }).join('')+'</span>';
}
function rdSpark(D){
  var pts=(D.tren||[]).filter(function(d){ return d.ritase>0&&d.devActualPct!=null; });
  if(pts.length<2) return '';
  var W=110,H=36,mx=Math.max.apply(null,[0.05].concat(pts.map(function(d){return Math.abs(d.devActualPct);})));
  var xy=pts.map(function(d,i){
    return (4+i*(W-8)/(pts.length-1)).toFixed(1)+','+(H/2-d.devActualPct/mx*(H/2-4)).toFixed(1);
  }).join(' ');
  return '<svg class="rd-hl-spark" viewBox="0 0 '+W+' '+H+'" aria-hidden="true"><polyline points="'+xy+'" fill="none" stroke-width="2.2" stroke-linejoin="round"/></svg>';
}
function rdHighlight(D){
  var R=D.kpi.rentang, A=rdAnalysis(D), C=A.perbandingan;
  var tren=rdTrenLabel(R.devActualPct,C.adaPembanding?C.sebelumnya.devActualPct:null);
  var poW=rdWorst(D.po), jlW=rdWorst(D.jalur), trW=rdWorst(D.transportir);
  var jalurSorted=D.jalur.slice().sort(function(a,b){return a.label.localeCompare(b.label,'id',{numeric:true});});
  var card=function(label,big,bigCls,sub,extra){
    return '<div class="kpi rd-hl"><div class="l">'+label+'</div><div class="rd-hl-row"><div class="v '+(bigCls||'')+'">'+big+'</div>'+(extra||'')+'</div><div class="s">'+sub+'</div></div>';
  };
  return '<div class="kpis k4 rd-hls">'+
    card('TREN SELISIH',rdPct(R.devActualPct,2),R.devActualPct!=null&&R.devActualPct<0?'neg':'',
      'tera vs flowmeter · <span class="'+tren.cls+'">'+tren.t+(tren.a?' '+tren.a:'')+'</span>',rdSpark(D))+
    card('SELISIH PER PO',poW?rdPct(poW.devActualPct,2):'-',poW&&poW.devActualPct<0?'neg':'',
      poW?'PO terburuk · '+esc(poW.transportir||poW.label)+(poW.transportir?' · <span class="mono">'+esc(poW.label)+'</span>':''):'belum ada data')+
    card('SELISIH PER JALUR',jlW?esc(jlW.label):'-',jlW&&jlW.devActualPct<0?'neg':'',
      jlW?'paling minus · '+rdPct(jlW.devActualPct,2):'belum ada data',
      rdMiniBars(jalurSorted,jlW,function(l){ return String(l).replace(/^Jalur\s*/,''); }))+
    card('SELISIH PER TRANSPORTIR',trW?esc(trW.label):'-',trW&&trW.devActualPct<0?'neg':'',
      trW?'paling minus · '+rdPct(trW.devActualPct,2):'belum ada data',
      rdMiniBars(D.transportir,trW))+
  '</div>';
}
function rdJalurTrendChart(D){
  var A=rdAnalysis(D), rows=A.harianJalur||[];
  var dates=(D.tren||[]).map(function(d){return d.tanggal;});
  var colors={'Jalur 5':'#2563EB','Jalur 6':'#E4572E','Jalur 7':'#1E8A55'};
  var palette=['#2563EB','#E4572E','#1E8A55','#7C3AED','#B45309'];
  var jalurList=[];
  rows.forEach(function(r){ if(jalurList.indexOf(r.jalur)<0) jalurList.push(r.jalur); });
  jalurList.sort(function(a,b){return a.localeCompare(b,'id',{numeric:true});});
  var byKey={}; rows.forEach(function(r){ byKey[r.jalur+'|'+r.tanggal]=r; });
  var series=jalurList.map(function(j,i){
    return {label:j,color:colors[j]||palette[i%palette.length],
      vals:dates.map(function(t){ var r=byKey[j+'|'+t]; return r&&r.ritase>0?r.devActualPct:null; })};
  }).filter(function(x){ return x.vals.some(function(v){return v!=null;}); });
  if(!series.length) return uiEmpty('Belum ada data selisih per jalur pada rentang ini','');
  var W=960,H=280,L=64,Rr=18,T=18,B=38;
  var mx=0.30;
  series.forEach(function(x){ x.vals.forEach(function(v){ if(v!=null) mx=Math.max(mx,Math.abs(v)); }); });
  mx*=1.15;
  var X=function(i){ return dates.length<2?L+(W-L-Rr)/2:L+i*(W-L-Rr)/(dates.length-1); };
  var Y=function(v){ return T+(mx-v)/(2*mx)*(H-T-B); };
  var o='';
  [0.30,0,-0.30].forEach(function(v){
    o+='<line x1="'+L+'" x2="'+(W-Rr)+'" y1="'+Y(v).toFixed(1)+'" y2="'+Y(v).toFixed(1)+'" class="'+(v===0?'zero':'tol')+'"/>'+
       '<text x="'+(L-8)+'" y="'+(Y(v)+4).toFixed(1)+'" text-anchor="end" font-size="11">'+(v>0?'+':'')+v.toFixed(2).replace('.',',')+'%</text>';
  });
  series.forEach(function(x){
    var run=[];
    var flush=function(){
      if(run.length>1) o+='<polyline points="'+run.join(' ')+'" fill="none" stroke="'+x.color+'" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>';
      run=[];
    };
    x.vals.forEach(function(v,i){
      if(v==null){ flush(); return; }
      run.push(X(i).toFixed(1)+','+Y(v).toFixed(1));
      o+='<circle cx="'+X(i).toFixed(1)+'" cy="'+Y(v).toFixed(1)+'" r="3" fill="'+x.color+'" class="point" tabindex="0" data-rd-day="'+dates[i]+'"><title>'+esc(x.label)+' · '+rdDay(dates[i])+' · '+rdPct(v,2)+'</title></circle>';
    });
    flush();
  });
  var tickIdx=[0,Math.floor((dates.length-1)/4),Math.floor((dates.length-1)/2),Math.floor(3*(dates.length-1)/4),dates.length-1]
    .filter(function(v,i,a){ return a.indexOf(v)===i; });
  tickIdx.forEach(function(i){
    var d=new Date(dates[i]+'T00:00:00');
    o+='<text x="'+X(i).toFixed(1)+'" y="'+(H-12)+'" text-anchor="middle" font-size="11">'+
      d.toLocaleDateString('id-ID',{day:'numeric',month:'short'})+'</text>';
  });
  var legend='<div class="rd-legend">'+series.map(function(x){
    return '<span><i style="background:'+x.color+'"></i>'+esc(x.label)+'</span>';
  }).join('')+'</div>';
  return legend+'<div class="rd-chart-scroll"><svg class="rd-chart" viewBox="0 0 '+W+' '+H+'" role="img" '+
    'aria-label="Grafik tren selisih per hari per jalur dalam persen dengan batas plus minus 0,30 persen">'+o+'</svg></div>';
}
function rdTrendRows(rows,prevRows,key,labelOf){
  var prev=rdPrevMap(prevRows,key);
  return rows.map(function(r){
    var p=prev[r.label], t=rdTrenLabel(r.devActualPct,p?p.devActualPct:null);
    return '<tr><td><b>'+esc(labelOf?labelOf(r):r.label)+'</b></td>'+
      '<td class="r num '+(r.devActualPct!=null&&r.devActualPct<0?'neg':'')+'"><b>'+rdPct(r.devActualPct,2)+'</b></td>'+
      '<td class="'+t.cls+'">'+t.t+(t.a?' '+t.a:'')+'</td></tr>';
  }).join('');
}
function rdTrendTables(D){
  var A=rdAnalysis(D);
  var poRows=D.po.filter(function(r){return r.volume>0;}).slice()
    .sort(function(a,b){return (a.devActualPct==null?99:a.devActualPct)-(b.devActualPct==null?99:b.devActualPct);})
    .slice(0,8);
  var jalurSorted=D.jalur.filter(function(r){return r.volume>0;}).slice()
    .sort(function(a,b){return a.label.localeCompare(b.label,'id',{numeric:true});});
  return '<div class="grid2">'+
    '<div class="card"><h3><span>Tren selisih per PO</span></h3>'+
      rdTable('<th>PO</th><th class="r">Selisih %</th><th>Tren</th>',
        rdTrendRows(poRows,A.poSebelumnya,'po',function(r){ return (r.transportir?r.transportir+' · ':'')+r.label; }))+'</div>'+
    '<div class="card"><h3><span>Tren selisih per jalur</span></h3>'+
      rdTable('<th>Jalur</th><th class="r">Selisih %</th><th>Tren</th>',
        rdTrendRows(jalurSorted,A.jalurSebelumnya,'jalur'))+'</div>'+
  '</div>';
}

function rdRender(D){
  var st=rdState(), K=D.kpi, R=K.rentang, A=rdAnalysis(D), C=A.perbandingan;
  var deltaBulan=K.deltaBulanPct==null
    ? 'belum ada pembanding bulan lalu'
    : (K.deltaBulanPct>=0?'▲ ':'▼ ')+rdPct(Math.abs(K.deltaBulanPct))+' vs tanggal sama bulan lalu';
  var topTr=D.transportir.length?D.transportir[0]:null, drill=st.transportir||st.jalur||st.storage||st.po;
  var html='';
  if(D.meta.holdPenerimaan) html+='<div class="rd-banner" role="alert">Hold penerimaan aktif: input penerimaan baru sedang ditahan admin.</div>';
  /* 4 highlight tren selisih (mockup 2026-12-27): tanpa ritase/approval/total.
     Detail lain tetap di Analisa lanjutan di bawah. */
  html+=rdHighlight(D);
  if(!R.ritase){
    html+='<div class="card">'+uiEmpty('Belum ada penerimaan pada rentang dan filter ini',
      D.meta.dataMin?'Data tersedia '+rdDay(D.meta.dataMin)+' – '+rdDay(D.meta.dataMax)+'.':'')+'</div>';
  }
  html+=uiCC('Tren selisih per hari (%)','Garis putus-putus = batas 0,30% · di bawah nol = tera lebih kecil dari flow','',rdJalurTrendChart(D));
  html+=rdTrendTables(D);
  var main=html; html='';
  html+=rdCompareHtml(D);
  html+='<div class="card"><div class="ds-pad"><div class="rd-mini">'+
    '<div'+(drill?' class="rd-click" role="button" tabindex="0" data-rd-drill="'+esc(drill)+'"':'')+'><small>Diterima bulan ini</small><b>'+n0(K.bulanIni.volume)+' L</b><span>'+K.bulanIni.ritase+' ritase · '+esc(deltaBulan)+(D.meta.dataMax?' · data s/d '+rdDay(D.meta.dataMax):'')+'</span></div>'+
    '<div'+(topTr?' class="rd-click" role="button" tabindex="0" data-rd-drill="'+esc(topTr.label)+'"':'')+'><small>Konsentrasi transportir</small><b'+(topTr&&topTr.sharePct>70?' class="t-bad"':'')+'>'+(topTr?esc(topTr.label)+' '+rdPct(topTr.sharePct):'-')+'</b><span>'+(topTr?('share terbesar · '+topTr.ritase+' ritase · selisih '+rdPct(topTr.devActualPct,2)):'belum ada data')+'</span></div>'+
    '<div><small>Selisih terhadap DO</small><b>'+rdSigned(R.devDo)+'</b><span>'+rdPct(R.devDoPct,2)+' · flowmeter vs DO</span></div>'+
  '</div></div></div>';
  html+=rdVendorStack(D);
  html+=rdDeviationFocus(D);
  html+=rdDailyTable(D);
  html+=rdMetricFocus(D);

  var maxSto=Math.max.apply(null,[1].concat(D.storage.map(function(r){return r.volume;})));
  var stoRows=D.storage.map(function(r){
    return '<tr class="clk" data-rd-term="'+esc(r.label)+'" tabindex="0"><td><b>'+esc(r.label)+'</b></td>'+
      '<td class="r num"><b>'+n0(r.volume)+'</b></td><td class="r num">'+rdPct(r.sharePct)+'</td><td class="r num">'+r.ritase+'</td>'+
      '<td>'+esc(r.terakhirDiisi||'-')+(r.lamaTidakDiisi?' <span class="bq warn">'+r.hariSejakTerakhir+' hari</span>':'')+'</td></tr>';
  }).join('');
  html+='<div class="card"><h3><span>Per tandon tujuan</span><small class="mu">terakhir diisi = kondisi saat ini</small></h3>'+
      '<div class="ds-pad">'+(D.storage.length?hBars(D.storage.map(function(r){return {l:r.label,v:r.volume,max:maxSto};}),
        function(r){return n0(r.v)+' L';},function(){return 'ch-s1';}):'<div class="empty">Belum ada data</div>')+'</div>'+
      rdTable('<th>Tandon</th><th class="r">Volume (L)</th><th class="r">Share</th><th class="r">Ritase</th><th>Terakhir diisi</th>',stoRows)+'</div>';

  var jalurSorted=D.jalur.slice().sort(function(a,b){return a.label.localeCompare(b.label,'id',{numeric:true});});
  var jalurRows=jalurSorted.map(function(r){
    return '<tr class="clk" data-rd-term="'+esc(r.label)+'" tabindex="0"><td><b>'+esc(r.label)+'</b></td>'+
      '<td class="r num">'+r.ritase+'</td><td class="r num"><b>'+n0(r.volume)+'</b></td><td class="r num">'+rdPct(r.sharePct)+'</td>'+
      '<td class="r">'+fdev(Math.round(r.devActual))+'</td><td class="r num">'+rdPct(r.devActualPct,2)+'</td>'+
      '<td class="r num">'+r.merahActual+' ('+rdPct(r.merahActualPct)+')</td>'+
      '<td class="r num">'+(r.loncatTanpaRevisi?'<span class="bq bad">'+r.loncatTanpaRevisi+'</span>':'0')+
      (r.loncatFlow!==r.loncatTanpaRevisi?' <small class="mu">dari '+r.loncatFlow+' loncat</small>':'')+'</td></tr>';
  }).join('');
  html+='<div class="card"><h3><span>Per jalur</span><small class="mu">detail flow di Jalur Report</small></h3>'+
    rdTable('<th>Jalur</th><th class="r">Bongkar</th><th class="r">Volume (L)</th><th class="r">Share</th><th class="r">Selisih ukur</th><th class="r">Selisih %</th><th class="r">Flow &gt; 0,30%</th><th class="r">Loncat tanpa revisi</th>',jalurRows)+'</div>';

  var poRows=D.po.map(function(r){
    return '<tr class="clk" data-rd-term="'+esc(r.label==='(kosong)'?'':r.label)+'" tabindex="0"><td class="mono"><b>'+esc(r.label)+'</b></td>'+
      '<td class="r num"><b>'+n0(r.volume)+'</b></td><td class="r num">'+rdPct(r.sharePct)+'</td><td class="r num">'+r.ritase+'</td>'+
      '<td>'+rdDay(r.awal)+' – '+rdDay(r.akhir)+'</td><td>'+rdDay(r.terakhir)+'</td>'+
      '<td><span class="bq '+(r.status==='aktif'?'ok':'warn')+'">'+(r.status==='aktif'?'Aktif':'Diam '+r.hariSejakTerakhir+' hari')+'</span></td></tr>';
  }).join('');
  html+='<div class="card"><h3><span>Per PO</span><small class="mu">kuota PO belum ada</small></h3>'+
    rdTable('<th>No. PO</th><th class="r">Volume diterima (L)</th><th class="r">Share</th><th class="r">Ritase</th><th>Aktivitas pada rentang</th><th>Bongkar terakhir</th><th>Status saat ini</th>',poRows)+'</div>';

  /*RD_STAGE2_START*/
  html+=rdQualityHtml(D)+rdOpsHtml(D)+rdAlertHtml(D);
  /*RD_STAGE2_END*/

  html+='<p class="rd-note">Volume = qty flow (flow akhir − flow awal), sama dengan stok dan Monthly Report. '+
    'Penerimaan Non-PO tidak masuk total. Persen deviasi tertimbang volume.</p>';
  html=main+'<details class="fold" data-keep="rdFold" data-pr-open'+keepOpen('rdFold')+'><summary>Analisa lanjutan<small>perbandingan periode, vendor × shift, flowmeter harian, metrik deviasi, tandon, jalur, PO, kualitas, operasional, alert</small></summary>'+html+'</details>';

  var body=$('#rdBody'); if(!body) return;
  body.innerHTML=html;
  body.querySelectorAll('[data-rd-term]').forEach(function(el){
    var go=function(){ rdDrill(el.dataset.rdTerm); };
    el.onclick=go;
    el.onkeydown=function(e){ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); go(); } };
  });
  body.querySelectorAll('[data-rd-day]').forEach(function(el){
    var go=function(){ rdDrill(st.transportir||st.jalur||st.storage||st.po,el.dataset.rdDay,el.dataset.rdDay); };
    el.onclick=go;
    el.onkeydown=function(e){ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); go(); } };
  });
  body.querySelectorAll('[data-rd-drill]').forEach(function(el){
    var go=function(){ rdDrill(el.dataset.rdDrill); };
    el.onclick=go;
    el.onkeydown=function(e){ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); go(); } };
  });
  body.querySelectorAll('[data-rd-vendor-filter]').forEach(function(el){
    el.onclick=function(){
      var v=el.dataset.rdVendorFilter;
      st.transportir=(st.transportir===v?'':v);
      pgRecvDash(); rdLoad();
    };
  });
  body.querySelectorAll('[data-rd-dev-metric]').forEach(function(el){
    el.onclick=function(){ RD.devMetric=el.dataset.rdDevMetric; rdRender(D); };
  });
}
/*RD_STAGE2_START*/
function rdQualityHtml(D){
  var Q=D.kualitas;
  var maxH=Math.max.apply(null,[1].concat(Q.histogram.map(function(b){return b.ritase;})));
  var histRows=Q.histogram.map(function(b){
    return '<tr><td>'+esc(b.label)+'</td><td class="r num"><b>'+b.ritase+'</b></td><td class="r num">'+rdPct(b.pct)+'</td></tr>';
  }).join('');
  var trukRows=Q.trukTerburuk.map(function(t,i){
    return '<tr><td class="c">'+(i+1)+'</td><td class="mono"><b>'+esc(t.nopol||'-')+'</b>'+(t.noLambung?' <small class="mu">'+esc(t.noLambung)+'</small>':'')+'</td>'+
      '<td>'+esc(t.transportir)+'</td><td class="r num"><b>'+t.ritase+'</b></td><td class="r num">'+n0(t.volume)+'</td>'+
      '<td class="r">'+fdev(Math.round(t.devActual))+'</td><td class="r num">'+rdPct(t.devActualPct,2)+'</td>'+
      '<td class="r num">'+t.merahActual+' ('+rdPct(t.merahActualPct)+')</td>'+
      '<td class="r num">'+(t.kalibrasiKedaluwarsa?'<span class="bq warn">'+t.kalibrasiKedaluwarsa+'</span>':'0')+'</td></tr>';
  }).join('');
  var rankTr=D.transportir.slice().sort(function(a,b){return Math.abs(b.devActual)-Math.abs(a.devActual);});
  var rankRows=rankTr.map(function(r,i){
    return '<tr><td class="c">'+(i+1)+'</td><td><b>'+esc(r.label)+'</b></td><td class="r num"><b>'+r.ritase+'</b></td>'+
      '<td class="r">'+fdev(Math.round(r.devActual))+'</td><td class="r num">'+rdPct(r.devActualPct,2)+'</td>'+
      '<td class="r num">'+r.merahActual+' ('+rdPct(r.merahActualPct)+')</td></tr>';
  }).join('');
  var wkRows=(Q.trenMingguan||[]).map(function(w){
    return '<tr><td>'+esc(w.minggu)+'</td><td class="r num"><b>'+w.ritase+'</b></td><td class="r num">'+n0(w.volume)+'</td>'+
      '<td class="r">'+fdev(Math.round(w.devActual))+'</td><td class="r num">'+rdPct(w.devActualPct,2)+'</td>'+
      '<td class="r num">'+w.merahActual+' ('+rdPct(w.merahActualPct)+')</td></tr>';
  }).join('');
  return   '<div class="card"><h3><span>Tren mingguan selisih pengukuran</span></h3>'+
    rdTable('<th>Minggu</th><th class="r">Ritase</th><th class="r">Volume (L)</th><th class="r">Selisih ukur (L)</th><th class="r">Selisih % volume</th><th class="r">Di atas toleransi</th>',wkRows)+
    (D.meta.dataMin?'<p class="rd-note">Data mulai '+rdDay(D.meta.dataMin)+'.</p>':'')+'</div>'+
  '<div class="ds-2">'+
    '<div class="card"><h3><span>Kualitas dan selisih pengukuran</span><small class="mu">batas 0,30%</small></h3><div class="ds-pad">'+
      '<div class="rd-mini">'+
        '<div><small>Deviasi actual</small><b>'+rdSigned(Q.devActual)+'</b><span>'+rdPct(Q.devActualPct,2)+' tertimbang volume</span></div>'+
        '<div><small>Deviasi DO</small><b>'+rdSigned(Q.devDo)+'</b><span>'+rdPct(Q.devDoPct,2)+' tertimbang volume</span></div>'+
        '<div><small>&gt; 0,30% actual</small><b>'+Q.merahActual+' ritase</b><span>'+rdPct(Q.merahActualPct)+' dari ritase</span></div>'+
        '<div><small>&gt; 0,30% DO</small><b>'+Q.merahDo+' ritase</b><span>'+rdPct(Q.merahDoPct)+' dari ritase</span></div>'+
        '<div><small>Rata-rata per ritase</small><b>'+rdSigned(Q.rataDevActualPerRitase)+'</b><span>rasio rata-rata per ritase '+rdPct(Q.rataRasioPerRitasePct,2)+'</span></div>'+
        '<div><small>Baris merah</small><b>'+Q.merah+' ritase</b><span>'+Q.merahTanpaApproval+' tanpa approval GL</span></div>'+
      '</div>'+
      '<h4 class="rd-subh">Distribusi selisih pengukuran per ritase</h4>'+
      hBars(Q.histogram.map(function(b){return {l:b.label,v:b.ritase,max:maxH};}),
        function(r){return r.v+' ritase';},function(){return 'ch-s1';})+
      rdTable('<th>Bucket selisih</th><th class="r">Ritase</th><th class="r">Share</th>',histRows)+
      '<p class="rd-note">Blend: RENDAH '+Q.blend.RENDAH+' · OK '+Q.blend.OK+' · WARNING '+Q.blend.WARNING+
      ' · MERAH '+Q.blend.MERAH+' · tanpa data '+Q.blend.tanpaData+'. Visual: '+
      Object.keys(Q.visual).map(function(k){return esc(k)+' '+Q.visual[k];}).join(' · ')+
      '. Kalibrasi kedaluwarsa saat bongkar: '+Q.kalibrasiKedaluwarsa.ritase+' ritase ('+rdPct(Q.kalibrasiKedaluwarsa.pct)+
      '). Revisi flow: '+Q.revisiFlow.ritase+' ritase ('+rdPct(Q.revisiFlow.pct)+').</p>'+
    '</div></div>'+
    '<div class="card"><h3><span>Truk selisih terbesar</span><small class="mu">min. 3 ritase, urut liter selisih</small></h3>'+
      rdTable('<th class="c">#</th><th>No. polisi</th><th>Transportir</th><th class="r">Ritase</th><th class="r">Volume (L)</th><th class="r">Selisih ukur</th><th class="r">Selisih %</th><th class="r">&gt; 0,30%</th><th class="r">Kalibrasi lewat</th>',
        trukRows,'Belum ada truk dengan minimal 3 ritase pada filter ini')+
      '</div>'+
  '</div>';
}
function rdOpsHtml(D){
  var O=D.operasional, R=D.rekonsiliasi;
  var shiftRows=O.perShift.map(function(r){
    return '<tr><td>Shift '+esc(r.shift)+'</td><td class="r num"><b>'+r.ritase+'</b></td><td class="r num">'+n0(r.volume)+'</td></tr>';
  }).join('');
  var fmRows=O.perFuelman.map(function(r){
    return '<tr><td>'+esc(r.nama)+'</td><td class="r num"><b>'+r.ritase+'</b></td><td class="r num">'+n0(r.volume)+'</td></tr>';
  }).join('');
  var jamAktif=O.perJamMulai.filter(function(h){return h.ritase;});
  var maxJam=Math.max.apply(null,[1].concat(jamAktif.map(function(h){return h.ritase;})));
  var fotoSrc=O.foto.perSource.map(function(s){
    return esc(s.source)+': '+s.lengkap+' lengkap, '+s.sebagian+' sebagian, '+s.kosong+' kosong dari '+s.ritase;
  }).join(' · ');
  return '<div class="ds-2">'+
    '<div class="card"><h3><span>Operasional</span><small class="mu">shift, fuelman, foto, durasi</small></h3><div class="ds-pad">'+
      '<div class="rd-mini">'+
        '<div><small>Foto lengkap (2 foto)</small><b>'+rdPct(O.foto.lengkapPct)+'</b><span>'+O.foto.lengkap+' lengkap · '+O.foto.sebagian+' sebagian · '+O.foto.kosong+' kosong</span></div>'+
        '<div><small>Durasi bongkar</small><b>'+(O.durasi.rataMenit==null?'-':Math.round(O.durasi.rataMenit)+' menit')+'</b><span>median '+(O.durasi.medianMenit==null?'-':Math.round(O.durasi.medianMenit)+' menit')+' · maks '+(O.durasi.maksMenit==null?'-':Math.round(O.durasi.maksMenit)+' menit')+'</span></div>'+
        '<div><small>Keterlambatan input</small><b>'+(O.keterlambatanInput.rataJam==null?'-':O.keterlambatanInput.rataJam.toFixed(1).replace('.',',')+' jam')+'</b><span>rata-rata dari jam selesai bongkar</span></div>'+
        '<div><small>Hold penerimaan</small><b>'+(O.holdPenerimaan?'Aktif':'Tidak aktif')+'</b><span>input terakhir '+esc(O.inputTerakhir||'-')+'</span></div>'+
      '</div><p class="rd-note">Foto per sumber: '+fotoSrc+'. Alert foto hanya untuk ritase APK.</p>'+
      '<h4 class="rd-subh">Ritase per jam mulai</h4>'+
      (jamAktif.length?hBars(jamAktif.map(function(h){return {l:String(h.jam).padStart(2,'0')+'.00',v:h.ritase,max:maxJam};}),
        function(r){return r.v+' ritase';},function(){return 'ch-s1';}):'<div class="empty">Belum ada data jam mulai</div>')+
    '</div>'+
    rdTable('<th>Input oleh</th><th class="r">Ritase</th><th class="r">Volume (L)</th>',fmRows)+'</div>'+
    '<div class="card"><h3><span>Rekonsiliasi</span><small class="mu">Non-PO terpisah dari total</small></h3><div class="ds-pad">'+
      '<div class="rd-mini">'+
        '<div><small>Diterima vs DO</small><b>'+n0(R.diterimaVsDo.diterima)+' L</b><span>DO '+n0(R.diterimaVsDo.do)+' L · selisih '+rdSigned(R.diterimaVsDo.selisih)+'</span></div>'+
        '<div><small>Diterima vs vol. tera</small><b>'+n0(R.diterimaVsTera.diterima)+' L</b><span>tera '+n0(R.diterimaVsTera.volTera)+' L · selisih '+rdSigned(R.diterimaVsTera.selisih)+'</span></div>'+
        '<div><small>Penerimaan Non-PO (terpisah)</small><b>'+n0(R.nonPo.volume)+' L</b><span>'+R.nonPo.ritase+' ritase · tidak masuk total penerimaan</span></div>'+
      '</div><p class="rd-note">'+esc(R.nonPo.catatan)+'</p>'+
      '<h4 class="rd-subh">Belum bisa dihitung</h4><ul class="rd-list">'+
      R.tidakLayak.map(function(x){return '<li><b>'+esc(x.metrik)+'</b> — '+esc(x.alasan)+'</li>';}).join('')+
      '</ul></div></div>'+
  '</div>';
}
function rdAlertHtml(D){
  var cards=D.alert.map(function(a){
    return '<div class="rd-alert '+a.severity+'"><div class="rd-alert-h"><b>'+esc(a.label)+'</b>'+
      '<span class="bq '+(a.severity==='bad'?'bad':a.severity==='warn'?'warn':'ok')+'">'+a.count+'</span></div>'+
      '<div class="rd-scope">'+(a.scope==='saat ini'?'Kondisi saat ini':'Pada rentang terpilih')+'</div>'+
      (a.id==='A1'&&a.pct!=null?'<div class="rd-meter" role="img" aria-label="Posisi '+rdPct(a.pct)+' terhadap target 20%"><i style="width:'+Math.min(100,a.pct)+'%"></i><em style="left:20%"></em></div>'+
        '<div class="rd-meter-l"><span>Posisi '+rdPct(a.pct)+'</span><span>Target 20%</span></div>':'')+
      '<p>'+esc(a.detail)+'</p></div>';
  }).join('');
  return '<div class="card"><h3><span>Alert ringkas</span></h3>'+
    '<div class="ds-pad"><div class="rd-alerts">'+cards+'</div></div></div>';
}
/*RD_STAGE2_END*/


function rdExport(){
  var D=RD.data;
  if(!D){ toast('Data belum dimuat'); return; }
  var st=rdState(), wb=XLSX.utils.book_new();
  var sheet=function(name,aoa){
    var ws=XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols']=aoa.reduce(function(acc,row){
      row.forEach(function(v,i){ acc[i]={wch:Math.max((acc[i]&&acc[i].wch)||10,String(v==null?'':v).length+2)}; });
      return acc;
    },[]);
    XLSX.utils.book_append_sheet(wb,ws,name.slice(0,31));
  };
  sheet('RINGKASAN',[
    ['Dashboard Penerimaan'],['Dari',st.from],['Sampai',st.to],
    ['Transportir',st.transportir||'Semua'],['Jalur',st.jalur||'Semua'],['Tandon',st.storage||'Semua'],
    ['PO',st.po||'Semua'],['Shift',st.shift||'Semua'],[],
    ['Metrik','Nilai'],
    ['Konteks periode',st.from+' s/d '+st.to+' · '+D.kpi.rentang.ritase+' ritase · data sistem mulai '+(D.meta.dataMin||'-')],
    ['Volume diterima bulan ini (L)',D.kpi.bulanIni.volume],['Ritase bulan ini',D.kpi.bulanIni.ritase],
    ['Volume rentang (L)',D.kpi.rentang.volume],['Ritase rentang',D.kpi.rentang.ritase],
    ['Total Qty flow (L)',D.analisis&&D.analisis.metrikHarian?D.analisis.metrikHarian.ringkasan.qtyFlow:D.kpi.rentang.volume],
    ['Rata-rata Qty flow per hari kalender (L)',D.analisis&&D.analisis.metrikHarian?D.analisis.metrikHarian.ringkasan.qtyFlowRataPerHariKalender:''],
    ['Dev. actual (L)',Math.round(D.kualitas.devActual)],['Lost % tertimbang volume',D.kualitas.devActualPct],
    ['Dev. DO (L)',Math.round(D.kualitas.devDo)],['Dev. DO % tertimbang volume',D.kualitas.devDoPct],
    ['Selisih pengukuran tera vs flowmeter (L)',Math.round(D.kualitas.devActual)],
    ['Selisih pengukuran % tertimbang volume',D.kualitas.devActualPct],
    ['Ritase di atas toleransi 0,30%',D.kualitas.merahActual],
    ['Persen ritase di atas toleransi',D.kualitas.merahActualPct],['Target persen ritase',20],
    ['Selisih vs DO (L)',Math.round(D.kualitas.devDo)],['Ritase selisih DO > 0,30%',D.kualitas.merahDo],
    ['Foto lengkap %',D.operasional.foto.lengkapPct],
    ['Penerimaan Non-PO terpisah (L)',D.rekonsiliasi.nonPo.volume],
    ['Periode pembanding',(D.analisis?D.analisis.perbandingan.dari:'')+' s/d '+(D.analisis?D.analisis.perbandingan.sampai:'')],
    ['Perubahan volume vs sebelumnya (L)',D.analisis?Math.round(D.analisis.perbandingan.volumeDelta):''],
    ['Perubahan volume vs sebelumnya %',D.analisis?D.analisis.perbandingan.volumeDeltaPct:''],
    ['Perubahan selisih pengukuran vs sebelumnya (L)',D.analisis?Math.round(D.analisis.perbandingan.devActualDelta):''],
    ['Catatan','Selisih pengukuran bukan bukti kehilangan; pembuktian losses menunggu rekonsiliasi SAP/BAST.'],
  ]);
  sheet('TREN',[['Tanggal','Qty flow (L)','Ritase','Dev. actual (L)','Lost %','Dev. DO (L)','Dev. DO %','Ritase Dev. actual > 0,30%','Ritase Dev. DO > 0,30%']]
    .concat(D.tren.map(function(d){return [d.tanggal,d.volume,d.ritase,Math.round(d.devActual),d.devActualPct,Math.round(d.devDo),d.devDoPct,d.merahActual,d.merahDo];})));
  if(D.analisis&&D.analisis.metrikHarian){
    var mh=D.analisis.metrikHarian, ms=mh.ringkasan;
    sheet('METRIK HARIAN',[['Tanggal','Ritase','Qty flow (L)','Dev. actual (L)','Lost %','Dev. DO (L)','Dev. DO %']]
      .concat(mh.rows.map(function(d){return [d.tanggal,d.ritase,d.qtyFlow,d.devActual==null?'':Math.round(d.devActual),d.lostPct==null?'':d.lostPct,d.devDo==null?'':Math.round(d.devDo),d.devDoPct==null?'':d.devDoPct];}))
      .concat([[],['RINGKASAN RENTANG','Nilai'],['Ritase',ms.ritase],['Hari kalender',ms.hariKalender],['Hari aktif',ms.hariAktif],
        ['Total Qty flow (L)',ms.qtyFlow],['Rata-rata Qty flow per hari kalender (L)',ms.qtyFlowRataPerHariKalender],
        ['Rata-rata Qty flow per hari aktif (L)',ms.qtyFlowRataPerHariAktif],['Dev. actual (L)',ms.devActual==null?'':Math.round(ms.devActual)],['Ritase dengan Dev. actual',ms.devActualRitase],
        ['Rata-rata Dev. actual per hari kalender (L)',ms.devActualRataPerHariKalender],['Lost % tertimbang volume',ms.lostPct],
        ['Lost % rata-rata harian aktif',ms.lostPctRataHarianAktif],['Dev. DO (L)',ms.devDo==null?'':Math.round(ms.devDo)],['Ritase dengan Dev. DO',ms.devDoRitase],
        ['Rata-rata Dev. DO per hari kalender (L)',ms.devDoRataPerHariKalender],['Dev. DO % tertimbang volume',ms.devDoPct],
        ['Dev. DO % rata-rata harian aktif',ms.devDoPctRataHarianAktif],
        ['Definisi','Dev. actual = vol. tera - Qty flow; Lost % = Dev. actual / Qty flow; Dev. DO = Qty flow - kapasitas DO; Dev. DO % = Dev. DO / Qty flow']]));
  }
  var prevVendor={}; if(D.analisis) D.analisis.vendorSebelumnya.forEach(function(r){prevVendor[r.transportir]=r;});
  sheet('TRANSPORTIR',[['Transportir','Volume (L)','Share %','Ritase','Rata/ritase','Volume periode sebelumnya (L)','Perubahan (L)','Selisih pengukuran','Selisih %','Ritase > 0,30%','Selisih vs DO']]
    .concat(D.transportir.map(function(r){var p=prevVendor[r.label];return [r.label,r.volume,r.sharePct,r.ritase,r.rataPerRitase,p?p.volume:'',p?Math.round(r.volume-p.volume):'',Math.round(r.devActual),r.devActualPct,r.merahActual,Math.round(r.devDo)];})));
  sheet('TANDON',[['Tandon','Volume (L)','Share %','Ritase','Terakhir diisi']]
    .concat(D.storage.map(function(r){return [r.label,r.volume,r.sharePct,r.ritase,r.terakhirDiisi||''];})));
  sheet('JALUR',[['Jalur','Bongkar','Volume (L)','Share %','Selisih pengukuran','Selisih %','Flow > 0,30%','Loncat tanpa revisi']]
    .concat(D.jalur.map(function(r){return [r.label,r.ritase,r.volume,r.sharePct,Math.round(r.devActual),r.devActualPct,r.merahActual,r.loncatTanpaRevisi];})));
  sheet('PO',[['No. PO','Volume diterima (L)','Share %','Ritase','Awal rentang','Akhir rentang','Bongkar terakhir','Status']]
    .concat(D.po.map(function(r){return [r.label,r.volume,r.sharePct,r.ritase,r.awal,r.akhir,r.terakhir,r.status];})));
  sheet('TRUK TERBURUK',[['No. polisi','No. lambung','Transportir','Ritase','Volume (L)','Selisih pengukuran','Selisih %','Ritase > 0,30%']]
    .concat(D.kualitas.trukTerburuk.map(function(t){return [t.nopol,t.noLambung,t.transportir,t.ritase,t.volume,Math.round(t.devActual),t.devActualPct,t.merahActual];})));
  if(D.analisis){
    sheet('DEVIASI VENDOR SHIFT',[['Vendor','Shift','Ritase','Volume flowmeter (L)','Selisih pengukuran (L)','Selisih % tertimbang','Ritase > 0,30%','Persen ritase > 0,30%']]
      .concat(D.analisis.vendorShift.map(function(r){return [r.transportir,r.shift,r.ritase,r.volume,Math.round(r.devActual),r.devActualPct,r.merahActual,r.merahActualPct];})));
    var hs=[];
    D.analisis.harianShift.forEach(function(d){d.shifts.forEach(function(r){hs.push([d.tanggal,r.shift,r.ritase,r.volume,Math.round(r.devActual),r.devActualPct,r.merahActual,r.merahActualPct]);});});
    sheet('HARIAN SHIFT',[['Tanggal','Shift','Ritase','Total flowmeter (L)','Selisih pengukuran (L)','Selisih % tertimbang','Ritase > 0,30%','Persen ritase > 0,30%']].concat(hs));
    sheet('PERBANDINGAN',[['Metrik','Rentang terpilih','Periode sebelumnya','Perubahan','Perubahan % / poin'],
      ['Volume flowmeter (L)',D.analisis.perbandingan.sekarang.volume,D.analisis.perbandingan.sebelumnya.volume,Math.round(D.analisis.perbandingan.volumeDelta),D.analisis.perbandingan.volumeDeltaPct],
      ['Ritase',D.analisis.perbandingan.sekarang.ritase,D.analisis.perbandingan.sebelumnya.ritase,D.analisis.perbandingan.ritaseDelta,D.analisis.perbandingan.ritaseDeltaPct],
      ['Selisih pengukuran (L)',Math.round(D.analisis.perbandingan.sekarang.devActual),Math.round(D.analisis.perbandingan.sebelumnya.devActual),Math.round(D.analisis.perbandingan.devActualDelta),D.analisis.perbandingan.devActualPctPoint],
      ['Persen ritase > 0,30%',D.analisis.perbandingan.sekarang.merahActualPct,D.analisis.perbandingan.sebelumnya.merahActualPct,D.analisis.perbandingan.merahActualPctPoint,'poin %']]);
  }
  sheet('ALERT',[['Kode','Alert','Scope','Jumlah','Detail']]
    .concat(D.alert.map(function(a){return [a.id,a.label,a.scope==='saat ini'?'Kondisi saat ini':'Pada rentang terpilih',a.count,a.detail];})));
  var nm='DASHBOARD_PENERIMAAN_'+st.from+'_sd_'+st.to+'.xlsx';
  XLSX.writeFile(wb,nm); toast('Export: '+nm);
}
/*RD_END*/
/* ================== DASHBOARD DAILY v2: SLA per unit ================== */
function slaPeriodKey(tgl, gran) {
  if (gran === 'M') return tgl.slice(0, 7);
  if (gran === 'W') { var d = new Date(Date.UTC(+tgl.slice(0, 4), +tgl.slice(5, 7) - 1, +tgl.slice(8, 10))); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0'); }
  return tgl;
}
var SLA = { meta: null, base: null, from: '', to: '', gran: 'D', preset: '', f: { kat: '', kat1: '', kat2: '', model: '', owner: '', shift: '', ft: '', q: '', onlyHm: false }, sort: { k: 'liter', d: -1 }, pg: 1, per: 15, view: [], sel: null, det: null, detTx: null, detTab: 'per', txPg: 1, mirror: null };
function slaF1(v){ return v==null?'–':Number(v).toFixed(1).replace('.',','); }
function slaF2(v){ return v==null?'–':Number(v).toFixed(2).replace('.',','); }
function slaF3(v){ return v==null?'–':Number(v).toFixed(3).replace('.',','); }
function slaSt(s){ return s==='OK'?chip('OK','ok'):s==='OVER'?chip('OVER','bad'):s==='NO HM'?chip('NO HM','warn'):s==='DISPENSER'?chip('DISPENSER','disp'):s==='TIDAK ISI'?chip('TIDAK ISI','mute'):chip('–','mute'); }
function slaNorm(s){ return String(s==null?'':s).toUpperCase().replace(/[\s\-_./]/g,''); }
function slaPlab(p, gran){ return gran==='M'?p:p.slice(8,10)+'/'+p.slice(5,7); }
/* garis nilai dengan lubang (null = putus, bukan 0) — svgLinePct yang ada khusus persen 0..1 */
function slaLine(labels, vals){
  var pts=[]; vals.forEach(function(v,i){ if(v!=null) pts.push({i:i,v:v}); });
  if(!pts.length) return uiEmpty('Belum ada HM pada periode ini','L/HM tidak terdefinisi tanpa HM.');
  var mn=Math.min.apply(null,pts.map(function(p){return p.v;})), mx=Math.max.apply(null,pts.map(function(p){return p.v;}));
  if(mx===mn){ mx=mn+1; mn=Math.max(0,mn-1); } else { var pad=(mx-mn)*0.1; mn=Math.max(0,mn-pad); mx=mx+pad; }
  var n=labels.length, step=Math.max(20,Math.min(56,500/Math.max(n,1))), W=50+n*step, H=170, top=20;
  var y=function(v){ return top+(1-(v-mn)/(mx-mn))*H; }, x=function(i){ return 44+i*step+step/2; }, o='';
  for(var g=0;g<=4;g++){ var gv=mn+(mx-mn)*g/4, gy=y(gv); o+='<line class="ch-grid" x1="40" x2="'+W+'" y1="'+gy+'" y2="'+gy+'"/><text class="ch-ax" x="36" y="'+(gy+3)+'" text-anchor="end" font-size="9">'+gv.toFixed(2).replace('.',',')+'</text>'; }
  var run=[];
  var flush=function(){ if(run.length>1) o+='<polyline class="ch-l2" points="'+run.map(function(p){return x(p.i).toFixed(1)+','+y(p.v).toFixed(1);}).join(' ')+'" fill="none" stroke-width="2.2" stroke-linejoin="round"/>'; run=[]; };
  vals.forEach(function(v,i){ if(v==null){ flush(); } else run.push({i:i,v:v}); });
  flush();
  pts.forEach(function(p){ var cx=x(p.i).toFixed(1), cy=y(p.v).toFixed(1);
    o+='<circle class="ch-dot ch-l2" cx="'+cx+'" cy="'+cy+'" r="4" stroke-width="2.5"><title>'+esc(labels[p.i])+': '+p.v.toFixed(2).replace('.',',')+'</title></circle>'+
      '<text class="ch-lbl" x="'+cx+'" y="'+(cy-9)+'" text-anchor="middle" font-size="9.5" font-weight="700">'+p.v.toFixed(2).replace('.',',')+'</text>'; });
  labels.forEach(function(l,i){ var cx=x(i).toFixed(1); o+='<text class="ch-lbl" x="'+cx+'" y="'+(top+H+14)+'" text-anchor="end" font-size="10" font-weight="600" transform="rotate(-45 '+cx+' '+(top+H+14)+')">'+esc(l)+'</text>'; });
  return '<svg viewBox="0 0 '+W+' '+(H+top+46)+'" class="bars" preserveAspectRatio="xMinYMin meet">'+o+'</svg>';
}
function pgSla(){
  var el=$('#page'); el.onclick=null;
  el.innerHTML=pageH('SLA Unit','','<button type="button" class="btn acc" id="slaXls">⬇ Export Excel</button>')+'<div id="slaBody"><div class="empty">Memuat…</div></div>';
  $('#slaXls').onclick=slaExport;
  if(SLA.meta){ slaPickDefault(); slaLoadRange(); return; }
  runC('apiSlaMeta',S.token).then(function(m){ SLA.meta=m; slaPickDefault(); slaLoadRange(); }).catch(fail);
  runC('apiDailyMirror',S.token,fuToday()).then(function(m){ SLA.mirror=m; var x=$('#slaMirror'); if(x) x.innerHTML=slaMirrorHtml(); }).catch(function(){});
}
function slaMirrorHtml(){
  var m=SLA.mirror; if(!m) return '';
  return 'Mirror hari ini ('+esc(m.day)+'): <b>'+n0(m.trx)+' trx · '+n0(m.liter)+' L</b> · <b>'+n0(m.menunggu)+'</b> menunggu review di INPUT TAHAN';
}
function slaPickDefault(){
  var m=SLA.meta; if(!m||!m.max) return;
  if(SLA.from&&SLA.to) return;
  var cur=fuMonth();
  if(m.max.slice(0,7)===cur){ SLA.from=cur+'-01'; SLA.to=m.max; SLA.preset='M:'+cur; }
  else { var last=m.months[m.months.length-1]; SLA.from=last+'-01'; SLA.to=last+'-'+String(new Date(+last.slice(0,4),+last.slice(5,7),0).getDate()).padStart(2,'0'); if(SLA.to>m.max) SLA.to=m.max; SLA.preset='M:'+last; }
  SLA.gran='D';
}
function slaPresetOpts(){
  var m=SLA.meta, o=[];
  m.months.slice().reverse().forEach(function(b){ o.push('<option value="M:'+b+'"'+(SLA.preset==='M:'+b?' selected':'')+'>'+monthName(b)+'</option>'); });
  if(m.max){ o.push('<option value="L7"'+(SLA.preset==='L7'?' selected':'')+'>7 hari terakhir</option>'); o.push('<option value="L30"'+(SLA.preset==='L30'?' selected':'')+'>30 hari terakhir</option>'); }
  return o.join('');
}
function slaApplyPreset(v){
  var m=SLA.meta; if(!v||!m) return;
  if(v.indexOf('M:')===0){ var b=v.slice(2); SLA.from=b+'-01'; SLA.to=b+'-'+String(new Date(+b.slice(0,4),+b.slice(5,7),0).getDate()).padStart(2,'0'); }
  else if(v==='L7'){ SLA.to=m.max; SLA.from=slaAddDays(m.max,-6); }
  else if(v==='L30'){ SLA.to=m.max; SLA.from=slaAddDays(m.max,-29); }
  if(m.min&&SLA.from<m.min) SLA.from=m.min;
  if(m.max&&SLA.to>m.max) SLA.to=m.max;
  SLA.preset=v; slaLoadRange();
}
function slaAddDays(k,n){ var d=new Date(k+'T00:00:00Z'); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10); }
function slaLoadRange(){
  var m=SLA.meta, body=$('#slaBody'); if(!m) return;
  if(!SLA.from||!SLA.to){ body.innerHTML='<div class="empty">Belum ada data SS6.</div>'; return; }
  if((Date.parse(SLA.to)-Date.parse(SLA.from))/86400000+1>93){ toast('Rentang tanggal maksimal 93 hari'); return; }
  body.innerHTML='<div class="empty">Memuat…</div>';
  runC('apiSlaRange',S.token,SLA.from,SLA.to,SLA.gran,{shift:SLA.f.shift,ft:SLA.f.ft}).then(function(b){
    if(S.page!=='fu-sla') return;
    SLA.base=b; SLA.pg=1;
    slaBodyRender(); slaApply(true);
  }).catch(fail);
}
function slaOpts(list,cur,all,extra){
  var o='<option value="">'+all+'</option>';
  (extra||[]).forEach(function(x){ o+='<option value="'+esc(x)+'"'+(cur===x?' selected':'')+'>'+esc(x)+'</option>'; });
  list.forEach(function(x){ o+='<option'+(cur===x?' selected':'')+'>'+esc(x)+'</option>'; });
  if(cur && list.indexOf(cur)<0 && (extra||[]).indexOf(cur)<0) o+='<option value="'+esc(cur)+'" selected>'+esc(cur)+' (tidak ada di rentang ini)</option>';
  return o;
}
function slaBodyRender(){
  var m=SLA.meta, b=SLA.base, f=SLA.f;
  var uniq=function(k){ var o={}; b.rows.forEach(function(r){ if(r[k]) o[r[k]]=1; }); return Object.keys(o).sort(); };
  var hasKat=b.rows.some(function(r){ return r.kat; });
  var hasKat1=b.rows.some(function(r){ return r.kat1; }), hasKat2=b.rows.some(function(r){ return r.kat2; });
  var ftList=b.ft.map(function(x){ return x.gs; });
  var nMore=['kat','kat1','kat2','model','owner','shift','ft'].filter(function(k){ return f[k]; }).length+(f.onlyHm?1:0);
  var gl=SLA.gran==='D'?'hari':SLA.gran==='W'?'minggu':'bulan';
  $('#slaBody').innerHTML=
   uiFilter({aria:'Filter SLA unit',
    fields:[uiFld('Preset','<select id="slaPreset">'+slaPresetOpts()+'</select>'),
      uiFld('Dari','<input type="date" id="slaFrom" value="'+SLA.from+'" min="'+(m.min||'')+'" max="'+(m.max||'')+'">'),
      uiFld('Sampai','<input type="date" id="slaTo" value="'+SLA.to+'" min="'+(m.min||'')+'" max="'+(m.max||'')+'">'),
      uiFld('Periode','<select id="slaGran"><option value="D"'+(SLA.gran==='D'?' selected':'')+'>Harian</option><option value="W"'+(SLA.gran==='W'?' selected':'')+'>Mingguan</option><option value="M"'+(SLA.gran==='M'?' selected':'')+'>Bulanan</option></select>'),
      uiFld('Cari unit','<input id="slaQ" class="q" placeholder="Kode unit…" value="'+esc(f.q)+'">')],
    more:['<label class="rd-fld" id="slaFldKat"'+(hasKat?'':' style="display:none"')+'><span>Kategori</span><select id="slaKat">'+slaOpts(uniq('kat'),f.kat,'Semua',['(belum terdaftar)'])+'</select></label>',
      uiFld('Kategori 1','<select id="slaKat1">'+slaOpts(uniq('kat1'),f.kat1,'Semua',['(tanpa kategori)','(belum terdaftar)'])+'</select>'),
      uiFld('Kategori 2','<select id="slaKat2">'+slaOpts(uniq('kat2'),f.kat2,'Semua',['(tanpa kategori)','(belum terdaftar)'])+'</select>'),
      uiFld('Model unit','<select id="slaModel">'+slaOpts(uniq('model'),f.model,'Semua')+'</select>'),
      uiFld('Owner','<select id="slaOwner">'+slaOpts(uniq('owner'),f.owner,'Semua')+'</select>'),
      uiFld('Shift','<select id="slaShift"><option value="">Semua</option><option value="1"'+(f.shift==='1'?' selected':'')+'>1</option><option value="2"'+(f.shift==='2'?' selected':'')+'>2</option></select>'),
      uiFld('FT','<select id="slaFt">'+slaOpts(ftList,f.ft,'Semua')+'</select>'),
      '<label class="chk"><input type="checkbox" id="slaHm"'+(f.onlyHm?' checked':'')+'> Hanya unit ber-HM</label>'],
    moreN:nMore,moreKey:'slaMore',
    meta:(b.belumTerdaftar?'<span class="sla-unreg"><b title="Model, owner dan kategori kosong. Angka untuk seluruh rentang, sebelum filter dimensi.">'+b.belumTerdaftar+' unit belum terdaftar</b> di Master Unit '+
        '<button type="button" class="btn ghost sm" id="slaUnregDl">Download daftar</button> <button type="button" class="btn ghost sm" id="slaUnregGo">Lihat di Unit bermasalah</button></span>':'')})+
   '<div id="slaMain"></div>';
  $('#slaPreset').onchange=function(){ slaApplyPreset(this.value); };
  var dateCh=function(){ var a=$('#slaFrom').value, c=$('#slaTo').value; if(!a||!c) return; if(c<a) c=a; SLA.from=a; SLA.to=c; SLA.preset=''; slaLoadRange(); };
  $('#slaFrom').onchange=dateCh; $('#slaTo').onchange=dateCh;
  $('#slaGran').onchange=function(){ SLA.gran=this.value; slaLoadRange(); };
  $('#slaShift').onchange=function(){ SLA.f.shift=this.value; slaLoadRange(); };
  $('#slaFt').onchange=function(){ SLA.f.ft=this.value; slaLoadRange(); };
  $('#slaKat').onchange=function(){ SLA.f.kat=this.value; slaApply(true); };
  $('#slaKat1').onchange=function(){ SLA.f.kat1=this.value; slaApply(true); };
  $('#slaKat2').onchange=function(){ SLA.f.kat2=this.value; slaApply(true); };
  $('#slaModel').onchange=function(){ SLA.f.model=this.value; slaApply(true); };
  $('#slaOwner').onchange=function(){ SLA.f.owner=this.value; slaApply(true); };
  var qT=null;
  $('#slaQ').oninput=function(){ var v=this.value; clearTimeout(qT); qT=setTimeout(function(){ SLA.f.q=v; slaApply(true); },350); };
  $('#slaHm').onchange=function(){ SLA.f.onlyHm=this.checked; slaApply(true); };
  var du=$('#slaUnregDl'); if(du) du.onclick=slaDlUnreg;
  var gu=$('#slaUnregGo'); if(gu) gu.onclick=function(){ goPage('belum'); };
}
function slaCmp(a,b){
  var k=SLA.sort.k, d=SLA.sort.d;
  if(k==='liter'&&d===-1){ var da=a.status==='DISPENSER'?1:0, db=b.status==='DISPENSER'?1:0; if(da!==db) return da-db; }
  var x=a[k], y=b[k];
  if(x==null||x==='') return 1; if(y==null||y==='') return -1;
  return (x<y?-1:x>y?1:0)*d;
}
function slaApply(resetPg){
  var f=SLA.f, b=SLA.base; if(!b) return;
  var dim=function(want,val,ter){ if(!want) return true; if(want==='(belum terdaftar)') return !ter; if(want==='(tanpa kategori)') return ter&&!val; return val===want; };
  var q=slaNorm(f.q);
  var v=b.rows.filter(function(r){
    if(!dim(f.kat,r.kat,r.terdaftar)) return false;
    if(!dim(f.kat1,r.kat1,r.terdaftar)) return false;
    if(!dim(f.kat2,r.kat2,r.terdaftar)) return false;
    if(f.model&&r.model!==f.model) return false;
    if(f.owner&&r.owner!==f.owner) return false;
    if(f.onlyHm&&!(r.totalHm>0)) return false;
    if(q&&slaNorm(r.unit).indexOf(q)<0) return false;
    return true;
  });
  v.sort(slaCmp);
  SLA.view=v; if(resetPg) SLA.pg=1;
  slaMainRender();
  var sm=document.querySelector('#slaBody .fbar-more>summary');
  if(sm){ var nm=['kat','kat1','kat2','model','owner','shift','ft'].filter(function(k){ return f[k]; }).length+(f.onlyHm?1:0);
    sm.textContent='Filter lainnya'+(nm?' ('+nm+' aktif)':'');
    var ms=$('#slaModel'); if(ms&&ms.value!==(f.model||'')&&[].some.call(ms.options,function(o){return o.value===(f.model||'');})) ms.value=f.model||''; }
}
function slaMainRender(){
  var v=SLA.view, b=SLA.base, el=$('#slaMain'); if(!el||!b) return;
  var liter=0, hmAll=0, literHm=0, hmHm=0, n=0, noHm=0, withHm=0;
  v.forEach(function(r){ liter+=r.liter; n+=r.n; if(r.status==='NO HM') noHm++; if(r.totalHm>0){ hmAll+=r.totalHm; withHm++; } if(r.totalHm>0&&r.status!=='DISPENSER'){ literHm+=r.liter; hmHm+=r.totalHm; } });
  var info=b.info||{};
  var s1=info.shift1||{trx:0,liter:0}, s2=info.shift2||{trx:0,liter:0};
  var per=b.periods, labels=per.map(function(p){ return slaPlab(p,SLA.gran); });
  var litP=per.map(function(p){ var s=0; v.forEach(function(r){ var x=r.b[p]; if(x) s+=x[0]; }); return Math.round(s*100)/100; });
  var lhmP=per.map(function(p){ var l=0,h=0; v.forEach(function(r){ var x=r.b[p]; if(x&&x[1]>0&&r.status!=='DISPENSER'){ l+=x[0]; h+=x[1]; } }); return h>0?Math.round(l/h*100)/100:null; });
  var byModel={};
  v.forEach(function(r){ if(r.totalHm>0&&r.status!=='DISPENSER'&&r.model){ var g=byModel[r.model]||(byModel[r.model]={l:0,h:0}); g.l+=r.liter; g.h+=r.totalHm; } });
  var models=Object.keys(byModel).map(function(m){ return {l:m,v:byModel[m].l/byModel[m].h}; }).sort(function(a,b){ return b.v-a.v; }).slice(0,8);
  var g3Max=models.length?Math.max.apply(null,models.map(function(x){ return x.v; })) : 1;
  var perPg=SLA.per, total=v.length, pages=perPg?Math.ceil(total/perPg):1, pg=Math.min(SLA.pg,pages)||1; SLA.pg=pg;
  var pageRows=perPg?v.slice((pg-1)*perPg,pg*perPg):v;
  var cols=[['unit','Kode Unit',1],['model','Model Unit',1],['owner','Owner',1],['kat','Kategori',1,1],['n','Total Pengisian'],['liter','Qty Total'],['hmAwal','HM Awal',0,1],['hmAkhir','HM Akhir',0,1],['totalHm','Total HM'],['lhm','L/HM'],['hml','HM/L',0,1],['std','Standar L/HM',0,1],['status','Status',1],['dibuang','HM Diabaikan',0,1],['dariHm','HM dari sheet HM',0,1]];   // 4th flag: secondary column (.opt)
  var txtCols={unit:1,model:1,owner:1,kat:1,status:1};
  var th=cols.map(function(c){ return '<th data-s="'+c[0]+'" class="'+(c[2]?'l':'')+(c[3]?' opt':'')+'">'+c[1]+(SLA.sort.k===c[0]?'<span class="arr">'+(SLA.sort.d>0?'▲':'▼')+'</span>':'')+'</th>'; }).join('');
  var tN=0,tL=0,tH=0; v.forEach(function(r){ tN+=r.n; tL+=r.liter; tH+=r.totalHm; });
  var rowsHtml=pageRows.map(function(r){
    return '<tr class="click" data-u="'+esc(r.unit)+'"><td><b>'+esc(r.unit)+'</b>'+(r.terdaftar?'':'<span class="unreg" title="Belum terdaftar di Master Unit"></span>')+'</td>'+
    '<td>'+esc(r.model||'–')+'</td><td>'+esc(r.owner||'–')+'</td><td class="opt">'+esc(r.kat||'–')+'</td>'+
    '<td class="r num">'+n0(r.n)+'</td><td class="r num"><b>'+n0(r.liter)+'</b></td>'+
    '<td class="r num opt">'+slaF1(r.hmAwal)+'</td><td class="r num opt">'+slaF1(r.hmAkhir)+'</td><td class="r num">'+slaF1(r.totalHm)+'</td>'+
    '<td class="r num"><b>'+slaF2(r.lhm)+'</b></td><td class="r num opt">'+slaF3(r.hml)+'</td><td class="r num opt">–</td>'+
    '<td class="c">'+slaSt(r.status)+'</td><td class="c num opt">'+(r.dibuang||'–')+'</td><td class="c num opt">'+(r.dariHm||'–')+'</td></tr>'; }).join('');
  var ftRows=(b.ft||[]).map(function(f){ return '<tr><td><b>'+esc(f.gs)+'</b></td><td class="r num">'+n0(f.s1trx)+' / '+n0(f.s1liter)+'</td><td class="r num">'+n0(f.s2trx)+' / '+n0(f.s2liter)+'</td><td class="r num"><b>'+n0(f.liter)+'</b></td><td class="r num">'+n0(f.units)+'</td><td class="r num">'+n0(f.fuelmen)+'</td><td class="r num">'+n0(f.maxVol)+'</td><td class="c">'+(f.jamMin?f.jamMin.slice(0,5)+'–'+(f.jamMax||'').slice(0,5):'–')+'</td></tr>'; }).join('');
  var gl=SLA.gran==='D'?'hari':SLA.gran==='W'?'minggu':'bulan';
  /* phase 3: 4 KPI, one chart, the unit table; L/HM charts and the per-FT summary folded */
  el.innerHTML=
   '<div class="kpis k4">'+
   kpiU('Qty total',n0(liter),'L',n0(v.length)+' unit')+
   kpiU('Pengisian',n0(n),'kali',v.length?'rata-rata '+slaF2(n?liter/n:null)+' L per pengisian · unit terfilter':'')+
   kpiU('Cakupan HM',n0(withHm)+' / '+n0(v.length),'unit','total HM '+slaF1(hmAll)+' jam mesin')+
   kpiU('Unit NO HM',n0(noHm),'unit','dari '+n0(v.length)+' unit',noHm?'warn':'ok')+'</div>'+
   uiCC('Qty per '+gl,fdate(SLA.from)+' – '+fdate(SLA.to)+' · liter','',svgBars(labels,[{name:'Qty total',cls:'ch-s1',vals:litP}],{noLegend:1}))+
   '<div class="card tc'+tcCls('sla')+'"><h3><span>Rekap SLA per unit</span><span class="tools">'+tcBtn('sla')+'</span></h3><div class="tb-bar"><span class="tools"><select id="slaPerPg" aria-label="Baris per halaman">'+[10,15,50,100].map(function(x){ return '<option value="'+x+'"'+(SLA.per===x?' selected':'')+'>'+x+' / hal</option>'; }).join('')+'<option value="0"'+(SLA.per===0?' selected':'')+'>Semua</option></select>'+
   '<button class="btn ghost sm" id="slaPrev"'+(pg<=1?' disabled':'')+'>‹ Sebelumnya</button><span>Hal '+pg+' / '+pages+' ('+n0(total)+' unit)</span><button class="btn ghost sm" id="slaNext"'+(pg>=pages?' disabled':'')+'>Berikutnya ›</button></span></div>'+
   '<div class="tbl-wrap u-h520"><table class="dense"><thead><tr>'+th+'</tr></thead><tbody>'+(rowsHtml||'<tr><td colspan="15" class="empty">Tidak ada unit sesuai filter</td></tr>')+'</tbody>'+
   '<tfoot><tr><td colspan="3">TOTAL ('+n0(total)+' unit)</td><td class="opt"></td><td class="r num">'+n0(tN)+'</td><td class="r num">'+n0(tL)+'</td><td class="opt"></td><td class="opt"></td><td class="r num">'+slaF1(tH)+'</td>'+
     '<td></td><td class="opt"></td><td class="opt"></td><td></td><td class="opt"></td><td class="opt"></td></tr></tfoot></table></div></div>'+
   '<details class="fold" data-keep="slaLhm" data-pr-open'+keepOpen('slaLhm')+'><summary>L/HM<small>data pendukung, standar L/HM belum ada</small></summary>'+
   '<p class="note one">Status OVER/OK muncul setelah standar L/HM diisi di Master Unit. HM harian 0 = 1x isi per hari (normal). Garis putus = tidak ada HM.</p>'+
   '<div class="grid2">'+uiCC('L/HM per '+gl,'liter per jam mesin, unit dispenser tidak dihitung','',slaLine(labels,lhmP))+
   '<div class="card cc"><div class="cc-h"><div><h3>Rata-rata L/HM per model unit</h3><p class="sub">klik baris untuk filter model unit</p></div></div><div class="cc-b" id="slaG3">'+(models.length?hBars(models.map(function(x){ return {l:x.l,v:x.v,max:g3Max}; }),function(r){ return slaF2(r.v); }):uiEmpty('Belum ada model ber-HM pada periode ini',''))+'</div></div></div></details>'+
   '<details class="fold" data-keep="slaFt" data-pr-open'+keepOpen('slaFt')+'><summary>Per FT dan shift<small>'+(info.ftCount||0)+' FT aktif · seluruh rentang, sebelum filter dimensi</small></summary>'+
   '<p class="note one">Shift 1: <b>'+n0(s1.trx)+' trx / '+n0(s1.liter)+' L</b> · Shift 2: <b>'+n0(s2.trx)+' trx / '+n0(s2.liter)+' L</b> · rata-rata <b>'+slaF2(info.avgPerTrx)+' L</b> per pengisian · '+n0(info.multiFt||0)+' unit ('+slaF2(info.multiFtPct||0)+'%) isi di lebih dari 1 FT (normal).</p>'+
   '<div class="card"><h3>Ringkas per FT (seluruh rentang)</h3><div class="tbl-wrap u-h320"><table class="dense"><thead><tr><th>FT</th><th>Shift 1 (trx / liter)</th><th>Shift 2 (trx / liter)</th><th>Total liter</th><th>Unit berbeda</th><th>Fuelman berbeda</th><th>Isi terbesar</th><th>Jam pertama–terakhir</th></tr></thead><tbody>'+(ftRows||'<tr><td colspan="8" class="empty">Tidak ada data FT</td></tr>')+'</tbody></table></div></div></details>';
  el.querySelectorAll('th[data-s]').forEach(function(thx){ thx.onclick=function(){ var k=thx.dataset.s; SLA.sort={k:k,d:SLA.sort.k===k?-SLA.sort.d:(txtCols[k]?1:-1)}; slaApply(false); }; });
  el.querySelectorAll('tr[data-u]').forEach(function(tr){ tr.onclick=function(){ slaOpenUnit(tr.dataset.u); }; });
  $('#slaPerPg').onchange=function(){ SLA.per=+this.value; SLA.pg=1; slaApply(false); };
  $('#slaPrev').onclick=function(){ if(SLA.pg>1){ SLA.pg--; slaApply(false); } };
  $('#slaNext').onclick=function(){ if(SLA.pg<pages){ SLA.pg++; slaApply(false); } };
  var g3=$('#slaG3');
  if(g3) g3.querySelectorAll('.hb-r').forEach(function(row,i){ row.style.cursor='pointer'; row.onclick=function(){ SLA.f.model=models[i].l; slaBodyRender(); slaApply(true); }; });
}
function slaExport(){
  if(!SLA.view.length){ toast('Tidak ada baris untuk diekspor'); return; }
  var aoa=[['DARI',SLA.from],['SAMPAI',SLA.to],[]];
  aoa.push(['KODE UNIT','MODEL UNIT','OWNER','KATEGORI','TOTAL PENGISIAN','QTY TOTAL','HM AWAL','HM AKHIR','TOTAL HM','L/HM','HM/L','STANDAR L/HM','STATUS']);
  SLA.view.forEach(function(r){ aoa.push([r.unit,r.model||'',r.owner||'',r.kat||'',r.n,r.liter,r.hmAwal==null?'':r.hmAwal,r.hmAkhir==null?'':r.hmAkhir,r.totalHm,r.lhm==null?'':r.lhm,r.hml==null?'':r.hml,'',r.status]); });
  var ws=XLSX.utils.aoa_to_sheet(aoa), wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,ws,'SLA');
  XLSX.writeFile(wb,'SLA_UNIT_'+SLA.from+'_sd_'+SLA.to+'.xlsx'); toast('Export: SLA_UNIT_'+SLA.from+'_sd_'+SLA.to+'.xlsx');
}
function slaDlUnreg(){
  runC('apiBelumTerdaftar',S.token,SLA.from,SLA.to).then(function(r){
    var aoa=[['SUMBER','KODE','TRX','LITER']];
    r.rows.forEach(function(x){ aoa.push([x.sumber,x.kode,x.trx,x.liter]); });
    var ws=XLSX.utils.aoa_to_sheet(aoa), wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,ws,'BELUM TERDAFTAR');
    XLSX.writeFile(wb,'UNIT_BELUM_TERDAFTAR.xlsx'); toast('Export: UNIT_BELUM_TERDAFTAR.xlsx');
  }).catch(fail);
}
/* ---------- modal Detail Unit ---------- */
function slaOpenUnit(unit){
  SLA.sel=unit; SLA.txPg=1; SLA.detTab='per'; SLA.det=null; SLA.detTx=null;
  modal(unit,'<div class="empty">Memuat…</div>');
  Promise.all([runC('apiSlaUnit',S.token,unit,SLA.from,SLA.to),runC('apiSlaUnitTx',S.token,unit,SLA.from,SLA.to,1)])
    .then(function(x){ SLA.det=x[0]; SLA.detTx=x[1]; slaDetRender(); })
    .catch(function(e){ $('#modalRoot .mb').innerHTML='<div class="err">'+esc(e.message||e)+'</div>'; });
}
function slaDetPerAgg(){
  var agg={}, order=[];
  (SLA.det.daily||[]).forEach(function(d){ var p=slaPeriodKey(d.tgl,SLA.gran); var a=agg[p];
    if(!a){ a=agg[p]={p:p,n:0,liter:0,hm:0,awal:null,akhir:null}; order.push(p); }
    a.n+=d.n; a.liter+=d.liter; a.hm=Math.round((a.hm+d.hm)*10)/10;
    if(a.awal===null&&d.awal!==null) a.awal=d.awal;
    if(d.akhir!==null) a.akhir=d.akhir; });
  return order.map(function(p){ return agg[p]; });
}
function slaDetRender(){
  var d=SLA.det; if(!d) return;
  var totN=0,totL=0,totH=0,hmA=null,hmZ=null;
  (d.daily||[]).forEach(function(x){ totN+=x.n; totL+=x.liter; totH+=x.hm; if(hmA===null&&x.awal!==null) hmA=x.awal; if(x.akhir!==null) hmZ=x.akhir; });
  var perAgg=slaDetPerAgg();
  var labels=perAgg.map(function(a){ return slaPlab(a.p,SLA.gran); });
  var lhm=totH>0?Math.round(totL/totH*100)/100:null;
  $('#modalRoot .mb').innerHTML=
   '<div class="note">'+esc(d.model||'–')+' · '+esc(d.owner||'–')+' · '+esc(d.kat||'–')+
   ' · Kat 1: '+esc(d.kat1||'–')+' · Kat 2: '+esc(d.kat2||'–')+' · Periode '+esc(SLA.from)+' – '+esc(SLA.to)+
   ' · Standar: – · Status: '+slaSt(d.status)+(d.terdaftar?'':' · <b>Belum terdaftar</b>')+'</div>'+
   '<div class="kpis">'+kpi('Total Pengisian',n0(totN),'kali')+kpi('Qty Total',n0(totL),'liter')+kpi('Total HM',slaF1(totH),'')+
   kpi('HM Awal',slaF1(hmA))+kpi('HM Akhir',slaF1(hmZ))+kpi('L/HM',slaF2(lhm),'')+'</div>'+
   '<div class="ds-2"><div class="card"><h3>Qty per periode</h3><div class="pp-ch">'+svgBars(labels,[{name:'Qty',cls:'ch-s1',vals:perAgg.map(function(a){ return a.liter; })}])+'</div></div>'+
   '<div class="card"><h3>HM per periode</h3><div class="pp-ch">'+svgBars(labels,[{name:'HM',cls:'ch-s2',vals:perAgg.map(function(a){ return a.hm; })}])+'</div></div></div>'+
   '<div class="card"><h3>L/HM per periode</h3><div class="pp-ch">'+slaLine(labels,perAgg.map(function(a){ return a.hm>0?Math.round(a.liter/a.hm*100)/100:null; }))+'</div></div>'+
   '<div class="tb-bar"><span class="tools"><button class="btn sm'+(SLA.detTab==='per'?'':' ghost')+'" data-tab="per">Per Periode</button><button class="btn sm'+(SLA.detTab==='bln'?'':' ghost')+'" data-tab="bln">Tren Bulanan</button><button class="btn sm'+(SLA.detTab==='tx'?'':' ghost')+'" data-tab="tx">Transaksi SS6</button></span></div>'+
   '<div id="slaDetTab"></div>';
  $('#modalRoot').querySelectorAll('[data-tab]').forEach(function(b){ b.onclick=function(){ SLA.detTab=b.dataset.tab; slaDetTabRender(); }; });
  slaDetTabRender();
}
function slaDetTabRender(){
  var box=$('#slaDetTab'); if(!box||!SLA.det) return;
  var d=SLA.det;
  if(SLA.detTab==='per'){
    var rows=slaDetPerAgg().map(function(a){ return '<tr><td>'+esc(a.p)+'</td><td class="r num">'+n0(a.n)+'</td><td class="r num">'+n0(a.liter)+'</td><td class="r num">'+slaF1(a.awal)+'</td><td class="r num">'+slaF1(a.akhir)+'</td><td class="r num">'+slaF1(a.hm)+'</td><td class="r num"><b>'+slaF2(a.hm>0?a.liter/a.hm:null)+'</b></td><td class="r num">'+slaF3(a.hm>0&&a.liter>0?a.hm/a.liter:null)+'</td></tr>'; }).join('');
    box.innerHTML='<div class="tbl-wrap u-h320"><table class="dense"><thead><tr><th>Periode</th><th>Pengisian</th><th>Qty</th><th>HM Awal</th><th>HM Akhir</th><th>Total HM</th><th>L/HM</th><th>HM/L</th></tr></thead><tbody>'+(rows||'<tr><td colspan="8" class="empty">Tidak ada data</td></tr>')+'</tbody></table></div>';
  } else if(SLA.detTab==='bln'){
    var mrows=(d.monthly||[]).map(function(m){ return '<tr><td>'+esc(m.bln)+'</td><td class="r num">'+n0(m.n)+'</td><td class="r num">'+n0(m.liter)+'</td><td class="r num">'+slaF1(m.hmAwal)+'</td><td class="r num">'+slaF1(m.hmAkhir)+'</td><td class="r num">'+slaF1(m.totalHm)+'</td><td class="r num"><b>'+slaF2(m.lhm)+'</b></td><td class="r num">'+slaF3(m.hml)+'</td><td class="c">'+slaSt(m.status)+'</td></tr>'; }).join('');
    box.innerHTML='<div class="tbl-wrap u-h320"><table class="dense"><thead><tr><th>Bulan</th><th>Pengisian</th><th>Qty</th><th>HM Awal</th><th>HM Akhir</th><th>Total HM</th><th>L/HM</th><th>HM/L</th><th>Status</th></tr></thead><tbody>'+(mrows||'<tr><td colspan="9" class="empty">Tidak ada data</td></tr>')+'</tbody></table></div>';
  } else {
    slaDetTxRender();
  }
  $('#modalRoot').querySelectorAll('[data-tab]').forEach(function(b){ b.classList.toggle('ghost',b.dataset.tab!==SLA.detTab); });
}
function slaDetTxRender(){
  var box=$('#slaDetTab'); if(!box) return;
  var t=SLA.detTx;
  if(!t){ box.innerHTML='<div class="empty">Memuat…</div>'; return; }
  var pages=Math.max(1,Math.ceil(t.total/t.perPage));
  var rows=t.rows.map(function(r){
    var hmMark=r.hm==null?chip('kosong','warn'):(r.abaikan?'⚠ ':'' )+(r.fromHm?'↳ ':'')+slaF1(r.hm);
    return '<tr><td>'+esc(r.tgl)+'</td><td class="c">'+(r.jam?esc(r.jam.slice(0,5)):'–')+'</td><td class="c">'+esc(String(r.shift==null?'–':r.shift))+'</td><td class="r num">'+n0(r.liter)+'</td><td class="r num">'+hmMark+'</td><td>'+esc(r.gs||'–')+'</td><td>'+esc(r.loc||'–')+'</td><td class="mono">'+esc(r.tid)+'</td></tr>'; }).join('');
  box.innerHTML='<div class="tbl-wrap u-h320"><table class="dense"><thead><tr><th>Tanggal</th><th>Jam</th><th>Shift</th><th>Qty</th><th>HM</th><th>Gas Station</th><th>Lokasi</th><th>Transaction ID</th></tr></thead><tbody>'+(rows||'<tr><td colspan="8" class="empty">Tidak ada transaksi</td></tr>')+'</tbody></table></div>'+
   '<div class="note">↳ = HM dari sheet HM · ⚠ = HM diabaikan (tidak urut / lonjakan) · kosong = tanpa HM · Hal '+t.page+' / '+pages+' ('+n0(t.total)+' transaksi) '+
   '<button class="btn ghost sm" id="slaTxPrev"'+(t.page<=1?' disabled':'')+'>‹</button> <button class="btn ghost sm" id="slaTxNext"'+(t.page>=pages?' disabled':'')+'>›</button></div>';
  $('#slaTxPrev').onclick=function(){ if(t.page>1) slaDetTxLoad(t.page-1); };
  $('#slaTxNext').onclick=function(){ if(t.page<pages) slaDetTxLoad(t.page+1); };
}
function slaDetTxLoad(pg){
  SLA.txPg=pg; SLA.detTx=null; slaDetTxRender();
  runC('apiSlaUnitTx',S.token,SLA.sel,SLA.from,SLA.to,pg).then(function(t){ SLA.detTx=t; if(SLA.detTab==='tx') slaDetTxRender(); }).catch(fail);
}

/* ================== REPORT: CLOSING STOCK ================== */

/* ===== 7 menu report: Cleanliness Filter Fuel, Discrepancy Fuel, SLA per kategori =====
   SLA kategori BUKAN hitungan baru: barisnya dipisah dari SLA Unit existing
   (apiSlaRange, konsumsi/boros L/HM yang sama). SLA A2B Wheel ditambah ringkasan
   SLA Pengisian HD existing. Achievement populasi tidak ditampilkan sampai
   populasi aktif per kategori dikunci. */
var R7={from:'',to:'',day:'',clean:null};
var R7CAT={
 'fu-sla-a2b-track':{t:'SLA A2B Track',re:/A2B ?TRACK|TRACK|PC ?3400|PC ?2000|PC ?1250|CAT ?395/},
 'fu-sla-a2b-wheel':{t:'SLA A2B Wheel',re:/A2B ?WHEEL|WHEEL|\bHD\b|\bDT\b|\bH5\b|\bSRT\b/},
 'fu-sla-a2s':{t:'SLA A2S',re:/\bA2S\b|DOZER|GRADER/},
 'fu-sla-non-a2b':{t:'SLA Non A2B',re:/NON ?A2B|TOWER|GENSET|MULTI ?FLOW|LIGHTING/},
 'fu-sla-sarana':{t:'SLA Sarana',re:/SARANA|\bBUS\b|\bELF\b/}};
function r7Match(r,cat){
  var txt=[r.kat,r.kat1,r.kat2,r.model].join(' ').toUpperCase();
  if(R7CAT[cat].re.test(txt)) return true;
  var pre=String(r.tipe||'').toUpperCase(), unit=String(r.unit||'').toUpperCase();
  if(cat==='fu-sla-a2b-wheel') return /^(HD|DT|H5|SRT)[\s\-]?\d/.test(unit);
  if(cat==='fu-sla-sarana') return pre==='LV'||pre==='MH'||/^(LV|MH|BUS|ELF)[\s\-]?\d/.test(unit);
  return false;
}
function pgSlaKategori(cat){
  var c=R7CAT[cat], el=$('#page'); el.onclick=null;
  el.innerHTML=pageH(c.t,'','')+'<div id="r7Body"><div class="empty">Memuat…</div></div>';
  var load=function(){
    runC('apiSlaRange',S.token,R7.from,R7.to,'D',{}).then(function(b){
      if(S.page!==cat) return;
      var rows=(b.rows||[]).filter(function(r){return r7Match(r,cat);});
      var liter=0,n=0,hm=0; rows.forEach(function(r){liter+=r.liter||0;n+=r.n||0;hm+=r.totalHm||0;});
      var boros=rows.filter(function(r){return r.lhm!=null;}).slice().sort(function(a,b){return b.lhm-a.lhm;});
      var tr=rows.slice().sort(function(a,b){return (b.lhm||0)-(a.lhm||0);}).map(function(r){
        return '<tr><td><b>'+esc(r.unit)+'</b></td><td>'+esc(r.model||'-')+'</td><td>'+esc(r.kat1||r.kat||'-')+'</td>'+
        '<td class="r num">'+n0(r.n)+'</td><td class="r num">'+n0(r.liter)+'</td><td class="r num">'+slaF1(r.totalHm)+'</td>'+
        '<td class="r num"><b>'+slaF2(r.lhm)+'</b></td><td class="c">'+slaSt(r.status)+'</td></tr>';}).join('');
      $('#r7Body').innerHTML=
        uiFilter({aria:'Filter '+c.t,fields:[uiFld('Dari','<input type="date" id="r7From" value="'+R7.from+'">'),
          uiFld('Sampai','<input type="date" id="r7To" value="'+R7.to+'">')],
          meta:'Dipisah dari SLA Unit berdasarkan kategori/model Master Unit · konsumsi L/HM sama dengan SLA Unit'})+
        '<div class="kpis k4">'+kpiU('Unit terisi',n0(rows.length),'unit','yang punya transaksi di rentang ini')+
        kpiU('Qty total',n0(liter),'L',n0(n)+' kali pengisian')+
        kpiU('Rata-rata konsumsi',hm>0?slaF2(liter/hm):'-','L/HM','total HM '+slaF1(hm)+' jam mesin')+
        kpiU('Paling boros',boros.length?esc(boros[0].unit):'-','',boros.length?slaF2(boros[0].lhm)+' L/HM':'belum ada HM')+'</div>'+
        (cat==='fu-sla-a2b-wheel'?'<div id="r7Hd"></div>':'')+
        (rows.length?'':'<div class="note" style="margin-bottom:12px">Belum ada unit yang cocok dengan kategori ini di Master Unit pada rentang ini. Isi kategori/model unit di Master Unit dulu, halaman ini terisi sendiri dari SLA Unit. Achievement populasi belum ditampilkan karena populasi aktif belum dikunci.</div>')+
        '<div class="card tc"><h3><span>Konsumsi per unit — urut paling boros</span></h3><div class="tbl-wrap u-h520">'+
        '<table class="dense"><thead><tr><th>Unit</th><th>Model</th><th>Kategori</th><th>Pengisian</th><th>Qty (L)</th><th>Total HM</th><th>L/HM</th><th>Status</th></tr></thead><tbody>'+
        (tr||'<tr><td colspan="8" class="empty">Tidak ada unit kategori ini</td></tr>')+'</tbody></table></div></div>';
      var ch=function(){var a=$('#r7From').value,b2=$('#r7To').value; if(!a||!b2)return; if(b2<a)b2=a; R7.from=a;R7.to=b2; load();};
      $('#r7From').onchange=ch; $('#r7To').onchange=ch;
      if(cat==='fu-sla-a2b-wheel'&&typeof slahdApi==='function'){
        Promise.all([1,2].map(function(sh){return slahdApi('/api/sla-hd?tanggal='+fuToday()+'&shift='+sh).catch(function(){return null;});}))
        .then(function(ds){ var x=$('#r7Hd'); if(!x||S.page!==cat)return;
          x.innerHTML='<div class="card"><h3><span>SLA Pengisian HD hari ini</span><span class="tools"><button type="button" class="btn ghost sm" id="r7HdGo">Buka SLA Pengisian HD</button></span></h3>'+
          ds.map(function(d,i){ return '<p class="note one">Shift '+(i+1)+': '+(d&&d.total?'<b>'+n0(d.sudah)+'/'+n0(d.total)+' terisi ('+d.persen+'%)</b> · '+n0(d.belum)+' belum · BD '+n0(d.bdTotal||0)+' unit tidak dihitung':'belum ada upload lokasi HD')+'</p>';}).join('')+'</div>';
          $('#r7HdGo').onclick=function(){goPage('fu-sla-hd');};
        });
      }
    }).catch(fail);
  };
  if(R7.from&&R7.to){ load(); return; }
  runC('apiSlaMeta',S.token).then(function(m){
    if(!m||!m.max){ $('#r7Body').innerHTML='<div class="empty">Belum ada data SS6.</div>'; return; }
    R7.to=m.max; R7.from=m.max.slice(0,7)+'-01'; load();
  }).catch(fail);
}
/* Discrepancy Fuel: laporan discrepancy + ITO (fc-discrepancy.js) di atas, tabel stok per storage di bawahnya */
function pgDiscrepancyFuel(){ pgDiscIto(); }
/** Tabel administrasi vs aktual per storage satu tanggal, dari ledger Closing Stock. shift 0 = dua-duanya. */
function discTabelStok(el,d,shift){
  el.innerHTML='<div class="empty">Memuat\u2026</div>';
  runC('apiFuelClosing',S.token,d).then(function(r){
    if(S.page!=='fu-discrepancy'||!el.isConnected) return;
    el.innerHTML='<div class="up-grid cl-grid">'+(r.shifts||[]).filter(function(x){return !shift||x.shift===shift;}).map(function(sh){
      var T={akhir:0,qty:0,sd:0,ak:0};
      var h=(sh.rows||[]).map(function(x){ T.akhir+=x.akhir||0; if(x.qty!=='')T.qty+=x.qty; if(x.shiftDev!=='')T.sd+=x.shiftDev; if(x.akum!=='')T.ak+=x.akum;
        return '<tr><td><b>'+esc(x.kode)+'</b></td><td class="r num">'+n0(x.akhir)+'</td><td class="r num">'+bfQtyLabel(x.qty,x.qtyDate,x.qtyShift,x.qtyCarried)+'</td>'+
        '<td class="r">'+fdev(x.shiftDev)+'</td><td class="r">'+fdev(x.akum)+'</td><td class="c">'+(x.shiftDev===''||!x.qty?'-':fpct(x.shiftDev/x.qty))+'</td></tr>';}).join('');
      return '<div class="card u-m0 tc"><h3><span>SHIFT-0'+sh.shift+' · '+fdate(d)+'</span></h3><div class="tbl-wrap">'+
      '<table class="dense"><thead><tr><th>Storage</th><th>ADM akhir</th><th>Aktual sounding</th><th>Dev. shift</th><th>Dev. akumulasi</th><th>% dev. shift</th></tr></thead><tbody>'+h+
      '</tbody><tfoot><tr><td>TOTAL</td><td class="r num">'+n0(T.akhir)+'</td><td class="r num">'+n0(T.qty)+'</td><td class="r">'+dev(T.sd)+'</td><td class="r">'+dev(T.ak)+'</td><td class="c">'+(T.qty?fpct(T.sd/T.qty):'-')+'</td></tr></tfoot></table></div></div>';
    }).join('')+'</div>';
  }).catch(function(e){ if(el.isConnected) el.innerHTML='<div class="empty">Tabel stok gagal dimuat: '+esc(e.message||e)+'</div>'; });
}
var CL={tanggal:'',dari:'',sampai:'',shift:1,foto:'',tab:'dashboard',sel:null};
function clApi(path,opt){ opt=opt||{};
  return fetch(path,{method:opt.method||'GET',headers:{'Content-Type':'application/json',Authorization:'Bearer '+S.token},
    body:opt.body?JSON.stringify(opt.body):undefined})
    .then(function(r){ return r.json().catch(function(){return {};}).then(function(j){
      if(!r.ok) throw new Error(j.error||('HTTP '+r.status)); return j; }); }); }
function clNilai(v){ return v?v.join('/'):'-'; }
function clCanEdit(){ return !!(S.user&&['ADMIN','SCM','GL'].indexOf(S.user.role)>=0&&(S.mode||S.user.mode||'GENERAL')==='GENERAL'); }
function clRpL(v){ return v==null?'-':'Rp '+Number(v).toFixed(2).replace('.',',')+'/L'; }
function clPass(v){ return v==null?'-':n0(v)+' L'; }
function clTargetNote(g){ if(!g||g.costRpL==null) return 'fuel pass belum tercatat, cost tampil -';
  return (g.capaiTarget?'sudah \u2264':'masih &gt;')+' target Rp '+g.target+'/L'; }
function cl3(v){ return v?v.join(' &nbsp; '):'- &nbsp; - &nbsp; -'; }
function clGrp(title,sub,g,total,sampleLabel,periodeLabel){
  var cell=function(v,st){ return '<td><b>'+cl3(v)+'</b><br>'+esc(st)+'</td>'; };
  return '<div class="card"><h3><span>'+title+'</span><span class="note">Target Cleanliness \u2264 '+g.target.join('/')+' \u00b7 '+sub+'</span></h3>'+
  '<table class="dense"><thead><tr><th>DAILY rata-rata</th><th>WEEKLY rata-rata</th><th>'+(periodeLabel||'MTD')+' rata-rata</th><th>'+sampleLabel+'</th></tr></thead><tbody><tr>'+
  cell(g.daily,g.statusDaily)+cell(g.weekly,g.statusWeekly)+cell(g.mtd,g.statusMtd)+
  '<td><b>'+g.sampleHariIni+' / '+total+'</b><br>'+sampleLabel.replace(' hari ini','')+'</td>'+
  '</tr></tbody></table></div>'; }
function clCostCard(x){
  var g=x.ganti||x;
  return '<div class="card u-m0"><h3><span>'+esc(x.lokasi)+'</span><span class="note">target \u2264 Rp '+g.target+'/L</span></h3>'+
  '<table class="dense"><thead><tr><th>Cost</th><th>Fuel pass (L)</th><th>Cost filter</th></tr></thead><tbody><tr>'+
  '<td>'+(g.totalBiaya?'Rp '+n0(g.totalBiaya):'-')+'</td><td>'+clPass(g.fuelPass)+'</td><td><b>'+clRpL(g.costRpL)+'</b></td></tr></tbody></table>'+
  '<p class="note one">Ganti filter '+(g.gantiTerakhir?fdate(g.gantiTerakhir)+' \u00b7 '+g.kali+' kali periode ini'+(g.totalFilter?' \u00b7 '+g.totalFilter+' filter':''):'belum ada data')+' \u00b7 '+clTargetNote(g)+'</p></div>'; }
function pgCleanliness(){
  if(!CL.tanggal) CL.tanggal=fuToday();
  if(!CL.sampai) CL.sampai=CL.tanggal;
  if(!CL.dari) CL.dari=CL.sampai.slice(0,7)+'-01';
  var shiftFld=uiFld('Shift','<select id="clS"><option value="1"'+(CL.shift===1?' selected':'')+'>Shift 1</option><option value="2"'+(CL.shift===2?' selected':'')+'>Shift 2</option></select>');
  $('#page').innerHTML=pageH('Cleanliness Filter Fuel','','')+
    uiFilter({aria:'Filter cleanliness',fields:CL.tab==='form'
      ? [uiFld('Tanggal','<input type="date" id="clD" value="'+CL.tanggal+'">'),shiftFld]
      : [uiFld('Dari','<input type="date" id="clDari" value="'+CL.dari+'">'),
         uiFld('Sampai','<input type="date" id="clSampai" value="'+CL.sampai+'">'),shiftFld],
      meta:'Input dari web saja \u00b7 edit/hapus khusus ADMIN/SCM/GL Mode General, alasan wajib'})+
    '<div class="tools" style="margin:8px 0"><button type="button" class="btn'+(CL.tab==='dashboard'?'':' ghost')+'" id="clTabD">Dashboard</button> '+
    '<button type="button" class="btn'+(CL.tab==='form'?'':' ghost')+'" id="clTabF">Form Input CL</button> '+
    '<button type="button" class="btn'+(CL.tab==='data'?'':' ghost')+'" id="clTabE">Data &amp; Edit/Hapus</button></div>'+
    '<div id="clBody"><div class="empty">Memuat…</div></div>';
  if(CL.tab==='form') $('#clD').onchange=function(){CL.tanggal=this.value;pgCleanliness();};
  else{
    $('#clDari').onchange=function(){ if(!this.value)return; CL.dari=this.value;
      if(CL.dari>CL.sampai) CL.sampai=CL.dari; pgCleanliness(); };
    $('#clSampai').onchange=function(){ if(!this.value)return; CL.sampai=this.value;
      if(CL.dari>CL.sampai) CL.dari=CL.sampai; pgCleanliness(); };
  }
  $('#clS').onchange=function(){CL.shift=+this.value;pgCleanliness();};
  $('#clTabD').onclick=function(){CL.tab='dashboard';pgCleanliness();};
  $('#clTabF').onclick=function(){CL.tab='form';pgCleanliness();};
  $('#clTabE').onclick=function(){CL.tab='data';pgCleanliness();};
  if(CL.tab==='form'){ clForm(); return; }
  if(CL.tab==='data'){ clData(); return; }
  clApi('/api/cleanliness?dari='+CL.dari+'&sampai='+CL.sampai+'&shift='+CL.shift).then(function(d){
    if(S.page!=='fu-cleanliness') return;
    var units=d.unitUpdate||[];
    var pl=d.periode.dari===d.periode.sampai.slice(0,7)+'-01'?'MTD':'PERIODE';
    $('#clBody').innerHTML=
      '<div class="card"><h3><span>DASHBOARD CLEANLINESS FUEL</span><span class="note">'+fdate(d.tanggal)+'</span></h3>'+
      '<p class="note one">Periode '+fdate(d.periode.dari)+' s/d '+fdate(d.periode.sampai)+'</p></div>'+
      clGrp('Transportir (FS Inlet)','Before Filter \u00b7 5 sample penerimaan / hari',d.transportir,5,'Sample hari ini',pl)+
      clGrp('Fuel Storage (Outlet Jalur)','After Filter \u00b7 Jalur 1 / 2 / 3',d.jalur,3,'Jalur tersample',pl)+
      clGrp('Fuel Truck &amp; FS10','After Filter \u00b7 26 unit',d.unit,26,'Unit tersample',pl)+
      '<div class="card"><h3><span>Overview cost filter outlet jalur &amp; FT</span><span class="note">Target jalur \u2264 36 \u00b7 FT \u2264 10 Rp/L</span></h3>'+
      '<table class="dense"><tbody>'+
      '<tr><td>Cost filter jalur periode</td><td><b>'+clRpL(d.costJalur.costRpL)+'</b> ('+clTargetNote(d.costJalur)+')</td><td>Cost filter FT periode</td><td><b>'+clRpL(d.costFt.costRpL)+'</b> ('+clTargetNote(d.costFt)+')</td></tr>'+
      '</tbody></table>'+
      '<h3><span>Cost Filter Jalur &amp; FT</span></h3>'+
      '<table class="dense"><thead><tr><th></th><th>Cost</th><th>Fuelpass Filter</th><th>Due</th><th>Ganti Terakhir</th><th>Lifetime Filter</th><th>Fuelpass / hari</th><th>Cost Filter</th></tr></thead><tbody>'+
      d.jalurDetail.concat([d.ftDetail]).map(function(x){ return '<tr><td><b>'+esc(x.lokasi)+'</b></td>'+
        '<td>'+(x.totalBiaya?'Rp '+n0(x.totalBiaya):'-')+'</td><td>'+clPass(x.fuelPass)+'</td><td>-</td>'+
        '<td>'+(x.gantiTerakhir?fdate(x.gantiTerakhir):'-')+'</td>'+
        '<td>'+(x.lifetimeHari==null?'-':x.lifetimeHari)+' Days</td><td>-</td><td><b>'+clRpL(x.costRpL)+'</b><br>'+clTargetNote(x)+'</td></tr>'; }).join('')+
      '</tbody></table>'+
      '<div class="up-grid cl-grid"><div><h3><span>Cleanliness Daily Jalur</span></h3>'+
      '<table class="dense"><tbody>'+d.dailyJalur.map(function(v,i){
        return '<tr><td><b>JALUR '+(i+1)+'</b></td><td>'+clNilai(v)+'</td></tr>'; }).join('')+'</tbody></table></div>'+
      '<div><h3><span>Cleanliness Daily Supplier</span></h3>'+
      '<table class="dense"><tbody>'+[0,1,2,3,4].map(function(i){
        return '<tr><td><b>Sample '+(i+1)+'</b></td><td>'+clNilai(d.dailySupplier[i])+'</td></tr>'; }).join('')+'</tbody></table></div></div></div>'+
      '<div class="card"><h3><span>Overview Cost Filter</span><span class="note">Target jalur \u2264 36 \u00b7 FT \u2264 10 Rp/liter</span></h3>'+
      '<table class="dense"><tbody>'+
      '<tr><td>Total biaya ganti filter jalur periode (Rupiah)</td><td class="r num"><b>'+n0(d.costJalur.totalBiaya)+'</b></td>'+
      '<td>Ganti filter jalur periode ini: '+d.costJalur.kali+' kali</td></tr>'+
      '<tr><td>Total fuel pass outlet jalur periode (Liter)</td><td class="r num"><b>'+clPass(d.costJalur.fuelPass)+'</b></td><td>'+(d.costJalur.fuelPass==null?'Belum ada flowmeter ganti tercatat (data lama tampil -)':'Selisih flowmeter ganti filter lokasi sama')+'</td></tr>'+
      '<tr><td>Cost filter jalur periode (Rupiah/liter)</td><td class="r num"><b>'+clRpL(d.costJalur.costRpL)+'</b></td><td>'+clTargetNote(d.costJalur)+'</td></tr>'+
      '<tr><td>Total fuel pass FT periode (Liter)</td><td class="r num"><b>'+clPass(d.costFt.fuelPass)+'</b></td><td>Ganti filter FT periode ini: '+d.costFt.kali+' kali'+(d.costFt.totalFilter?' \u00b7 '+d.costFt.totalFilter+' filter':'')+'</td></tr>'+
      '<tr><td>Cost filter FT periode (Rupiah/liter)</td><td class="r num"><b>'+clRpL(d.costFt.costRpL)+'</b></td><td>'+clTargetNote(d.costFt)+'</td></tr>'+
      '<tr><td>Cost jalur + FT (Rupiah/liter)</td><td class="r num"><b>'+clRpL(d.costGabungan.costRpL)+'</b></td><td>Fuel pass gabungan '+clPass(d.costGabungan.fuelPass)+'</td></tr>'+
      '</tbody></table></div>'+
      '<div class="up-grid cl-grid">'+d.jalurDetail.concat([d.ftDetail]).map(clCostCard).join('')+'</div>'+
      '<div class="card"><h3><span>Cost Filter per Unit</span><span class="note">Rp/liter siklus berjalan \u00b7 hijau = sudah \u2264 target FT (bisa ganti)</span></h3>'+
      ((d.costPerUnit||[]).length?'<div class="up-grid cl-grid">'+d.costPerUnit.map(clCostCard).join('')+'</div>'
        :'<div class="empty">Belum ada unit update CL / ganti filter pada periode ini.</div>')+'</div>'+
      '<div class="card"><h3><span>Unit update CL \u00b7 '+fdate(d.tanggal)+' Shift '+d.shift+'</span></h3>'+
      (units.length?'<table class="dense"><thead><tr><th>Unit</th><th>Nilai CL</th><th>Foto</th><th>Input oleh</th></tr></thead><tbody>'+
        units.map(function(u){ return '<tr><td><b>'+esc(u.lokasi)+'</b></td><td><b>'+clNilai(u.nilai)+'</b></td>'+
          '<td>'+(u.foto?'<button type="button" class="btn ghost sm" data-clfoto="'+esc(u.foto)+'">Lihat foto</button>':'-')+'</td>'+
          '<td>'+esc(u.by||'')+'</td></tr>'; }).join('')+'</tbody></table>'
        :'<div class="empty">Belum ada update CL pada shift ini.</div>')+'</div>';
    Array.prototype.forEach.call(document.querySelectorAll('[data-clfoto]'),function(b){
      b.onclick=function(){ fetch('/api/cleanliness/foto?f='+encodeURIComponent(b.dataset.clfoto),
        {headers:{Authorization:'Bearer '+S.token}}).then(function(r){return r.blob();})
        .then(function(bl){ window.open(URL.createObjectURL(bl),'_blank'); }).catch(fail); }; });
  }).catch(fail);
}
function clForm(){
  var nilai=function(id){ return '<span><input type="number" min="0" max="30" id="'+id+'1" style="width:56px"> / '+
    '<input type="number" min="0" max="30" id="'+id+'2" style="width:56px"> / '+
    '<input type="number" min="0" max="30" id="'+id+'3" style="width:56px"></span>'; };
  $('#clBody').innerHTML=
    '<div class="card"><h3><span>Form Input CL Maintank &amp; FT</span></h3>'+
    '<p class="note one">Tanggal '+fdate(CL.tanggal)+' · Shift '+CL.shift+' · nilai tiga angka, contoh 20/18/13</p>'+
    '<table class="dense"><tbody>'+
    '<tr><td><b>Transportir FS Inlet</b> (5 sample/hari, target ≤20/18/17)</td><td>'+nilai('clT')+'</td>'+
    '<td><button type="button" class="btn sm" data-clsave="TRANSPORTIR">Simpan</button></td></tr>'+
    [1,2,3].map(function(j){ return '<tr><td><b>Outlet Jalur '+j+'</b> (target ≤18/16/13)</td><td>'+nilai('clJ'+j)+'</td>'+
      '<td><button type="button" class="btn sm" data-clsave="JALUR" data-lok="JALUR '+j+'" data-pre="clJ'+j+'">Simpan</button></td></tr>'; }).join('')+
    '<tr><td><b>FT / FS10 per unit</b> (target ≤18/16/13)<br><input id="clUnit" placeholder="Kode unit, contoh FT2505"></td><td>'+nilai('clU')+'</td>'+
    '<td><button type="button" class="btn sm" data-clsave="UNIT">Simpan</button></td></tr>'+
    '<tr><td><b>Ganti Filter</b><br><input id="clGantiLok" placeholder="JALUR 1 / FT2505"> <input id="clBiaya" type="number" min="0" placeholder="Biaya Rp"><br>'+
    '<input id="clFlowmeter" type="number" min="0" step="any" placeholder="Flowmeter saat ganti (L)"> <input id="clJmlFilter" type="number" min="1" max="100" value="1"></td>'+
    '<td><input id="clKet" placeholder="Keterangan"><br><input id="clAlasanFlow" placeholder="Alasan bila flowmeter turun"></td>'+
    '<td><button type="button" class="btn sm" data-clsave="GANTI_FILTER">Simpan</button></td></tr>'+
    '</tbody></table>'+
    '<p class="note one">Fuel pass = flowmeter ganti ini - ganti sebelumnya lokasi sama \u00b7 cost = biaya / fuel pass \u00b7 target jalur \u2264 Rp 36/L, FT \u2264 Rp 10/L. Flowmeter lebih kecil ditolak kecuali alasan diisi.</p>'+
    '<p class="note one">Foto kebersihan solar: <input type="file" id="clFoto" accept="image/jpeg,image/png"> <span id="clFotoSt"></span></p></div>';
  $('#clFoto').onchange=function(){
    var f=this.files&&this.files[0]; if(!f) return;
    var rd=new FileReader();
    rd.onload=function(){ $('#clFotoSt').textContent='Mengupload…';
      clApi('/api/cleanliness/foto',{method:'POST',body:{data:rd.result}})
        .then(function(r){ CL.foto=r.foto; $('#clFotoSt').textContent='Foto terupload, ikut tersimpan saat Simpan.'; })
        .catch(function(e){ $('#clFotoSt').textContent='Gagal upload: '+e.message; }); };
    rd.readAsDataURL(f); };
  Array.prototype.forEach.call(document.querySelectorAll('[data-clsave]'),function(b){
    b.onclick=function(){
      var jenis=b.dataset.clsave, pre=b.dataset.pre||(jenis==='TRANSPORTIR'?'clT':'clU');
      var body={jenis:jenis,tanggal:CL.tanggal,shift:CL.shift,foto:CL.foto,
        lokasi:b.dataset.lok||(jenis==='UNIT'?$('#clUnit').value:jenis==='GANTI_FILTER'?$('#clGantiLok').value:'TRANSPORTIR')};
      if(jenis==='GANTI_FILTER'){ body.biaya=+$('#clBiaya').value||0; body.ket=$('#clKet').value;
        body.flowmeter=$('#clFlowmeter').value===''?null:+$('#clFlowmeter').value;
        body.jumlahFilter=+$('#clJmlFilter').value||1; body.alasanFlowmeter=$('#clAlasanFlow').value; }
      else body.nilai=[1,2,3].map(function(i){ return +document.getElementById(pre+i).value; });
      clApi('/api/cleanliness',{method:'POST',body:body}).then(function(){
        CL.foto=''; toast('Cleanliness tersimpan'); CL.tab='dashboard'; pgCleanliness();
      }).catch(fail); }; });
}

/* Data CL + ganti filter periode terpilih: edit/hapus khusus ADMIN/SCM/GL
   Mode General (server menolak selain itu), alasan wajib + audit_log. */
function clJenisLabel(j){ return {TRANSPORTIR:'Transportir',JALUR:'Jalur',UNIT:'Unit FT/FS10',GANTI_FILTER:'Ganti Filter'}[j]||j; }
function clData(){
  clApi('/api/cleanliness/records?dari='+CL.dari+'&sampai='+CL.sampai).then(function(d){
    if(S.page!=='fu-cleanliness'||CL.tab!=='data') return;
    var can=!!d.canEdit&&clCanEdit(), rows=d.records||[];
    $('#clBody').innerHTML='<div id="clEditBox"></div>'+
      '<div class="card"><h3><span>Data Cleanliness &amp; Ganti Filter</span><span class="note">'+fdate(d.dari)+' s/d '+fdate(d.sampai)+' \u00b7 '+rows.length+' data</span></h3>'+
      (can?'<p class="note one">Edit/hapus aktif untuk ADMIN/SCM/GL Mode General. Alasan wajib, tercatat di audit.</p>'
          :'<p class="note one">Lihat saja: edit/hapus khusus ADMIN/SCM/GL Mode General.</p>')+
      (rows.length?'<div class="tbl-wrap"><table class="dense"><thead><tr><th>Tanggal</th><th>Jenis</th><th>Lokasi</th><th>Nilai / Biaya</th><th>Flowmeter</th><th>Fuel pass</th><th>Cost</th><th>Input oleh</th>'+(can?'<th>Aksi</th>':'')+'</tr></thead><tbody>'+
        rows.map(function(u,i){ var g=u.jenis==='GANTI_FILTER';
          return '<tr><td>'+fdate(u.tanggal)+'<br>Shift '+u.shift+'</td><td>'+esc(clJenisLabel(u.jenis))+'</td><td><b>'+esc(u.lokasi)+'</b></td>'+
          '<td>'+(g?'Rp '+n0(u.biaya||0)+(u.jumlahFilter?'<br>'+u.jumlahFilter+' filter':''):'<b>'+clNilai(u.nilai)+'</b>')+(u.ket?'<br>'+esc(u.ket):'')+'</td>'+
          '<td>'+(g?(u.flowmeter==null?'-':n0(u.flowmeter)+' L'):'-')+'</td><td>'+(g?clPass(u.fuelPass):'-')+'</td>'+
          '<td>'+(g?clRpL(u.costRpL):'-')+'</td><td>'+esc(u.by||'')+(u.editedBy?'<br>edit: '+esc(u.editedBy):'')+'</td>'+
          (can?'<td><button type="button" class="btn ghost sm" data-cledit="'+i+'">Edit</button> <button type="button" class="btn ghost sm" data-cldel="'+i+'">Hapus</button></td>':'')+'</tr>'; }).join('')+
        '</tbody></table></div>'
        :'<div class="empty">Tidak ada data pada periode ini.</div>')+'</div>';
    Array.prototype.forEach.call(document.querySelectorAll('[data-cledit]'),function(b){
      b.onclick=function(){ clEditOpen(rows[+b.dataset.cledit]); }; });
    Array.prototype.forEach.call(document.querySelectorAll('[data-cldel]'),function(b){
      b.onclick=function(){ clDelOpen(rows[+b.dataset.cldel]); }; });
  }).catch(fail);
}
function clEditOpen(u){
  CL.sel=u; var g=u.jenis==='GANTI_FILTER', v=u.nilai||['','',''];
  $('#clEditBox').innerHTML='<div class="card"><h3><span>Edit '+esc(clJenisLabel(u.jenis))+' \u00b7 '+esc(u.lokasi)+'</span></h3>'+
    '<p class="note one">Tanggal <input type="date" id="clETgl" value="'+esc(u.tanggal)+'"> Shift '+
    '<select id="clEShift"><option value="1"'+(u.shift===1?' selected':'')+'>1</option><option value="2"'+(u.shift===2?' selected':'')+'>2</option></select> '+
    'Lokasi <input id="clELok" value="'+esc(u.lokasi)+'"></p>'+
    (g?'<p class="note one">Biaya Rp <input type="number" min="0" id="clEBiaya" value="'+(u.biaya||0)+'"> '+
       'Flowmeter saat ganti (L) <input type="number" min="0" step="any" id="clEFlow" value="'+(u.flowmeter==null?'':u.flowmeter)+'"> '+
       'Jumlah filter <input type="number" min="1" max="100" id="clEJml" value="'+(u.jumlahFilter||1)+'"></p>'
      :'<p class="note one">Nilai CL <input type="number" min="0" max="30" id="clEN1" value="'+v[0]+'"> / '+
       '<input type="number" min="0" max="30" id="clEN2" value="'+v[1]+'"> / '+
       '<input type="number" min="0" max="30" id="clEN3" value="'+v[2]+'"></p>')+
    '<p class="note one">Keterangan <input id="clEKet" value="'+esc(u.ket||'')+'"> '+
    '<b>Alasan edit (wajib)</b> <input id="clEAlasan" placeholder="Contoh: salah input nilai"></p>'+
    '<div class="tools"><button type="button" class="btn sm" id="clESave">Simpan Edit</button> '+
    '<button type="button" class="btn ghost sm" id="clECancel">Batal</button></div></div>';
  $('#clEditBox').scrollIntoView({behavior:'smooth',block:'start'});
  $('#clECancel').onclick=function(){ $('#clEditBox').innerHTML=''; CL.sel=null; };
  $('#clESave').onclick=function(){
    var alasan=$('#clEAlasan').value.trim();
    if(!alasan){ toast('\u26a0 Alasan edit wajib diisi'); return; }
    var body={tanggal:$('#clETgl').value,shift:+$('#clEShift').value,lokasi:$('#clELok').value,
      ket:$('#clEKet').value,alasan:alasan};
    if(g){ body.biaya=+$('#clEBiaya').value||0;
      body.flowmeter=$('#clEFlow').value===''?null:+$('#clEFlow').value;
      body.jumlahFilter=+$('#clEJml').value||1; body.alasanFlowmeter=alasan; }
    else body.nilai=[1,2,3].map(function(i){ return +document.getElementById('clEN'+i).value; });
    clApi('/api/cleanliness/'+encodeURIComponent(u.id),{method:'PUT',body:body})
      .then(function(){ toast('Data Cleanliness diubah'); CL.sel=null; pgCleanliness(); }).catch(fail); };
}
function clDelOpen(u){
  CL.sel=u;
  $('#clEditBox').innerHTML='<div class="card"><h3><span>Hapus '+esc(clJenisLabel(u.jenis))+' \u00b7 '+esc(u.lokasi)+' \u00b7 '+fdate(u.tanggal)+' Shift '+u.shift+'</span></h3>'+
    '<p class="note one">'+(u.jenis==='GANTI_FILTER'?'Biaya Rp '+n0(u.biaya||0)+' \u00b7 flowmeter '+(u.flowmeter==null?'-':n0(u.flowmeter)+' L'):'Nilai CL '+clNilai(u.nilai))+
    ' \u00b7 input oleh '+esc(u.by||'')+'. Data hilang dari dashboard, catatan hapus masuk audit.</p>'+
    '<p class="note one"><b>Alasan hapus (wajib)</b> <input id="clDAlasan" placeholder="Contoh: data dobel"></p>'+
    '<div class="tools"><button type="button" class="btn sm" id="clDYes">Hapus Permanen</button> '+
    '<button type="button" class="btn ghost sm" id="clDCancel">Batal</button></div></div>';
  $('#clEditBox').scrollIntoView({behavior:'smooth',block:'start'});
  $('#clDCancel').onclick=function(){ $('#clEditBox').innerHTML=''; CL.sel=null; };
  $('#clDYes').onclick=function(){
    var alasan=$('#clDAlasan').value.trim();
    if(!alasan){ toast('\u26a0 Alasan hapus wajib diisi'); return; }
    clApi('/api/cleanliness/'+encodeURIComponent(u.id),{method:'DELETE',body:{alasan:alasan}})
      .then(function(){ toast('Data Cleanliness dihapus'); CL.sel=null; pgCleanliness(); }).catch(fail); };
}

function pgFClosing(){
  if(typeof FCrcvDeny==='function'&&FCrcvDeny('Closing Stock')) return;   // RECEIVING bukan penerima lapangan: pemberitahuan, endpoint tidak dipanggil
  var d=F.cDay||fuToday(), field=tgFieldReceiver();
  var lim=field?' min="'+tgAddDays(fuToday(),-30)+'" max="'+fuToday()+'"':'';
  $('#page').innerHTML=(typeof FCrcvTabs==='function'?FCrcvTabs('fu-closing'):'')+pageH('Closing stock','',rpPrintBtn('cPrint'))+
    uiFilter({aria:'Filter closing stock',cls:'rp-fb',fields:[uiFld('Tanggal','<input type="date" id="cD" value="'+d+'"'+lim+' aria-label="Tanggal closing">')],metaId:'cMeta',meta:'Tanggal '+fdate(d)+' · shift 1 dan 2 · sumber ledger stok'})+
    '<div id="cBody"><div class="empty">Memuat…</div></div>';
  $('#cD').onchange=function(){F.cDay=this.value;pgFClosing();};
  $('#cPrint').onclick=function(){ rpKopPrint('CLOSING STOCK','Tanggal '+fdate(d)+' · shift 1 dan 2',$('#cBody')); };
  runC('apiFuelClosing',S.token,d).then(function(r){
    /* phase 3: same two shift cards and tables; Dev. shift and % behind "Kolom lengkap"; the per-shift note becomes one meta line + "Cara baca angka".
       The % column is Dev. shift ÷ aktual sounding: the header reads "% dev. shift" on screen (CSS), its cell text stays "%" for Export. */
    $('#cBody').innerHTML='<div class="up-grid cl-grid">'+r.shifts.map(function(sh){ var T={awal:0,inn:0,out:0,akhir:0,qty:0,sd:0,ak:0}, aktFS=0, aktFT=0, outFT=0, nZr=0;
      var h=sh.rows.map(function(x){ T.awal+=x.awal;T.inn+=x.inn;T.out+=x.out;T.akhir+=x.akhir; if(x.qty!==''){T.qty+=x.qty; if(x.jenis==='FT') aktFT+=x.qty; else aktFS+=x.qty;} if(x.jenis==='FT') outFT+=x.out; if(x.shiftDev!=='')T.sd+=x.shiftDev; if(x.akum!=='')T.ak+=x.akum;
        var z=x.jenis!=='MAINTANK'&&!Number(x.awal)&&!Number(x.inn)&&!Number(x.out)&&!Number(x.akhir)&&(x.qty===''||x.qty==null); if(z) nZr++;   // no stock, movement or sounding: hidden until asked
        return '<tr'+(z?' class="zr"':'')+'><td><b>'+esc(x.kode)+'</b></td><td class="r num">'+n0(x.awal)+'</td><td class="r num">'+n0(x.inn)+'</td><td class="r num">'+n0(x.out)+'</td><td class="r num"><b>'+n0(x.akhir)+'</b></td><td class="r num">'+bfQtyLabel(x.qty,x.qtyDate,x.qtyShift,x.qtyCarried)+'</td><td class="r opt">'+fdev(x.shiftDev)+'</td><td class="r">'+fdev(x.akum)+'</td><td class="c opt">'+(x.shiftDev===''||!x.qty?'-':fpct(x.shiftDev/x.qty))+'</td></tr>';}).join('');
      var k='cl'+sh.shift, zl='Tampilkan '+nZr+' storage tanpa data';
      return '<div class="card u-m0 tc'+tcCls('cl')+(nZr?' mv-c':'')+'"><h3><span>SHIFT-0'+sh.shift+' · Closing Stock '+fdate(d)+'</span><span class="tools">'+(nZr?'<button type="button" class="btn ghost sm" data-zr="'+zl+'" data-zr-hide="Sembunyikan storage tanpa data">'+zl+'</button>':'')+tcBtn('cl')+'</span></h3>'+
        '<div class="rd-meta cl-meta">Ledger stok shift '+sh.shift+' '+rpSndChip(sh.context)+'</div>'+
        '<div class="note pr-only">Sumber ledger stok shift '+sh.shift+'; penerimaan per transportir transaksi. Aktual = sounding terakhir s/d shift ini. '+esc(bfSndCtx(sh.context))+'.</div>'+
        '<div class="tbl-wrap"><table class="dense"><thead><tr><th>Unit</th><th>Stock awal</th><th>IN</th><th>OUT</th><th>ADM akhir</th><th>Aktual sounding</th><th class="opt">Dev. shift</th><th>Dev. akumulasi</th><th class="opt cl-pct" title="Dev. shift ÷ aktual sounding">%</th></tr></thead><tbody>'+h+
        '</tbody><tfoot><tr><td>TOTAL</td><td class="r num">'+n0(T.awal)+'</td><td class="r num">'+n0(T.inn)+'</td><td class="r num">'+n0(T.out)+'</td><td class="r num">'+n0(T.akhir)+'</td><td class="r num">'+n0(T.qty)+'</td><td class="r opt">'+dev(T.sd)+'</td><td class="r">'+dev(T.ak)+'</td><td class="c opt">'+(T.qty?fpct(T.sd/T.qty):'-')+'</td></tr></tfoot></table></div>'+
        '<table class="dense cl-sum"><tbody><tr><td>Stock aktual tandon FS10–FS15</td><td class="r num">'+n0(aktFS)+'</td></tr><tr><td>Stock aktual fuel truck</td><td class="r num">'+n0(aktFT)+'</td></tr><tr><td>Total pengeluaran fuel truck</td><td class="r num">'+n0(outFT)+'</td></tr>'+
        Object.keys(sh.transportir||sh.supplier||{}).map(function(k){return '<tr><td>Total penerimaan transportir '+esc(k)+' by FM</td><td class="r num">'+n0((sh.transportir||sh.supplier)[k])+'</td></tr>';}).join('')+'<tr><td><b>Total deviasi shift 0'+sh.shift+'</b></td><td class="r"><b>'+dev(T.sd)+'</b></td></tr></tbody></table>'+
        '</div>';}).join('')+'</div>';
  }).catch(fail);
}

/* ================== REPORT: STOCK FT / FS ================== */
/* ================== SIMULASI MAINTANK ================== */
function simNum(v){ var x=Number(String(v==null?'':v).replace(/\./g,'').replace(',','.')); return isFinite(x)?x:0; }
function simCompute(data,month){
  var p=data.params||{}, rows=data.rows||{}, out=[];
  var y=+month.slice(0,4), mo=+month.slice(5,7), nd=new Date(y,mo,0).getDate();
  /* chain from earliest stored date so opening/stok kapal carry into the month */
  var keys=Object.keys(rows).sort(), start=keys.length&&keys[0]<month+'-01'?keys[0]:month+'-01';
  var opening=null, kapal=simNum(p.stokAwalKapal), prevSupply=0, prevKeCk=0;
  for(var d=new Date(start+'T00:00:00Z'); ; d.setUTCDate(d.getUTCDate()+1)){
    var k=d.toISOString().slice(0,10); if(k>month+'-'+String(nd).padStart(2,'0')) break;
    var r=rows[k]||{};
    if(r.opening!==''&&r.opening!=null) opening=simNum(r.opening); else if(opening==null) opening=0;
    var terima=simNum(r.supplyPpn)+simNum(r.supplySadp)+simNum(r.supplyPwp)+simNum(r.supplyTem)+simNum(r.pengembalian)+simNum(r.supplyPpi);
    var keluar=simNum(r.pengeluaran), closing=opening+terima-keluar;
    kapal=kapal-prevSupply-prevKeCk+simNum(r.sandar)+simNum(r.koreksiKapal); prevSupply=simNum(r.supplyPpn); prevKeCk=simNum(r.keCk);
    var basis=simNum(p.basis)||1, cov=(closing-simNum(p.deadstock))/basis;
    var port=kapal-simNum(r.keCk)-simNum(r.supplyPpn), covPort=port/basis, gab=closing+port, covGab=gab/basis;
    var st=function(c){ return c<simNum(p.kritis)?'KRITIS':c<simNum(p.waspada)?'WASPADA':'AMAN'; };
    if(k.slice(0,7)===month) out.push({d:k,r:r,opening:opening,ruang:simNum(p.kapasitas)-opening,terima:terima,keluar:keluar,closing:closing,
      util:simNum(p.kapasitas)?closing/simNum(p.kapasitas):0,clDead:closing-simNum(p.deadstock),cov:cov,status:st(cov),
      kapal:kapal,port:port,covPort:covPort,statusPort:st(covPort),gab:gab,covGab:covGab,statusGab:st(covGab)});
    opening=closing;
  }
  return out;
}
function simStatusChip(s){ return '<span class="bq '+(s==='KRITIS'?'bad':s==='WASPADA'?'warn':'ok')+'">'+s+'</span>'; }
function pgSimulasi(){
  var m=F.simM||fuMonth();
  $('#page').innerHTML=pageH('Simulasi Maintank','','<span class="st-tools"><input type="month" id="simM" value="'+m+'" aria-label="Bulan">'+
    '<button type="button" class="btn ghost" id="simParam">Parameter</button>'+
    '<label class="btn ghost" for="simFcFile">Upload forecast cuaca</label><input type="file" id="simFcFile" accept=".xlsx,.xls,.csv" class="hidden">'+
    '<button type="button" class="btn" id="simSave">Simpan</button></span>')+
    '<div id="simBody"><div class="empty">Memuat…</div></div>';
  $('#simM').onchange=function(){ F.simM=this.value; pgSimulasi(); };
  runC('apiSimulasi',S.token).then(function(data){
    if(S.page!=='fu-simulasi') return;
    F.simData=data;
    var rows=simCompute(data,m);
    var body=rows.map(function(x){ var r=x.r;
      return '<tr><td class="nowrap"><button type="button" class="sim-date" data-d="'+x.d+'">'+fdate(x.d)+'</button></td>'+
      '<td>'+esc(r.jenis||'')+'</td><td class="r num">'+n0(x.opening)+'</td>'+
      '<td class="r num">'+n0(x.kapal)+'</td><td class="r num">'+n0(x.terima)+'</td><td class="r num">'+n0(x.keluar)+'</td>'+
      '<td class="r num"><b>'+n0(x.closing)+'</b></td><td class="r num">'+(x.util*100).toFixed(1).replace('.',',')+'%</td>'+
      '<td class="r num"><b>'+x.cov.toFixed(2).replace('.',',')+'</b></td><td>'+simStatusChip(x.status)+'</td>'+
      '<td class="r num">'+n0(x.port)+'</td><td class="r num">'+x.covPort.toFixed(2).replace('.',',')+'</td><td>'+simStatusChip(x.statusPort)+'</td>'+
      '<td class="r num">'+n0(x.gab)+'</td><td class="r num">'+x.covGab.toFixed(2).replace('.',',')+'</td><td>'+simStatusChip(x.statusGab)+'</td></tr>'; }).join('');
    var lastA=rows.filter(function(x){return x.d<=fuToday();}).pop()||rows[rows.length-1];
    var kritis=rows.filter(function(x){return x.status==='KRITIS';}).length;
    var kp='<div class="kpis k4">'+
      kpiU('Closing terakhir',lastA?n0(lastA.closing):'-','L',lastA?fdate(lastA.d)+' · '+esc(lastA.r.jenis||''):'')+
      kpiU('Coverage proyeksi maintank',lastA?lastA.cov.toFixed(2).replace('.',','):'-','hari',lastA?lastA.status+' · closing − deadstock ÷ basis · KRITIS <'+esc(data.params.kritis)+' · WASPADA <'+esc(data.params.waspada)+' hari':'',lastA&&lastA.status==='KRITIS'?'bad':lastA&&lastA.status==='WASPADA'?'warn':'ok')+
      kpiU('Stok kapal PPN',lastA?n0(lastA.kapal):'-','L',lastA?'coverage port '+lastA.covPort.toFixed(2).replace('.',',')+' hari':'')+
      kpiU('Hari KRITIS bulan ini',String(kritis),'hari','coverage maintank di bawah '+esc(data.params.kritis)+' hari',kritis?'bad':'ok')+'</div>';
    var kapalRows=rows.filter(function(x){var r=x.r||{};return r.jadwal||r.ketKapal||r.kargoPpn||r.kargoSadp;}).map(function(x){var r=x.r;
      return '<tr><td class="nowrap">'+fdate(x.d)+'</td><td>'+esc(r.jadwal||'-')+'</td><td>'+esc(r.ketKapal||'-')+'</td><td>'+esc(r.kargoPpn||'-')+'</td><td>'+esc(r.kargoSadp||'-')+'</td></tr>';}).join('');
    var kapalCard='<div class="card tc"><h3><span>Jadwal kapal · '+monthName(m)+'</span></h3><div class="tbl-wrap"><table class="dense"><thead><tr><th>Tanggal</th><th>Jadwal loading kapal</th><th>Keterangan kapal PPN</th><th>Kargo / PO PPN</th><th>Kargo / PO SADP</th></tr></thead><tbody>'+(kapalRows||'<tr><td colspan="5" class="empty">Belum ada jadwal kapal bulan ini</td></tr>')+'</tbody></table></div></div>';
    var fc=(data.forecast||[]).map(function(r){ return '<tr>'+r.map(function(c){ return '<td>'+esc(c)+'</td>'; }).join('')+'</tr>'; }).join('');
    $('#simBody').innerHTML=kp+
      '<div class="card tc"><h3><span>Simulasi harian · '+monthName(m)+'</span><small class="mu">Actual otomatis dari penerimaan & SS6, Plan diinput manual</small></h3>'+
      '<div class="tbl-wrap sim-wrap"><table class="dense sim-t"><thead><tr>'+
      '<th>Tanggal</th><th>Jenis</th><th>Opening</th><th>Stok kapal PPN</th><th>Total terima</th><th>Pengeluaran</th><th>Closing</th><th>Utilisasi</th><th>Coverage</th><th>Status</th><th>Stock port</th><th>Coverage port</th><th>Status</th><th>Gabungan</th><th>Coverage gab.</th><th>Status</th>'+
      '</tr></thead><tbody>'+body+'</tbody></table></div></div>'+kapalCard+
      (fc?'<div class="card tc"><h3><span>Forecast cuaca</span></h3><div class="tbl-wrap"><table class="dense"><thead><tr><th>Tanggal</th><th>Cuaca</th><th>Suhu (C)</th><th>RH (%)</th><th>Arah angin</th><th>Kecepatan angin</th><th>Visibility</th><th>Curah hujan</th><th>Durasi hujan</th><th>Sumber</th></tr></thead><tbody>'+fc+'</tbody></table></div></div>':'');
    document.querySelectorAll('.sim-date').forEach(function(btn){ btn.onclick=function(){ var x=rows.filter(function(y){return y.d===btn.dataset.d;})[0]; simEditDay(data,this.dataset.d,x); }; });
    $('#simSave').onclick=function(){
      var b=this; b.disabled=true;
      run('apiSimulasiSave',S.token,data).then(function(v){ F.simData=v; toast('Simulasi tersimpan'); pgSimulasi(); })
        .catch(function(e){ b.disabled=false; fail(e); });
    };
    $('#simParam').onclick=function(){ simParamModal(data); };
    $('#simFcFile').onchange=function(){ simForecastUpload(this.files[0],data); };
  }).catch(fail);
}
function simEditDay(data,d,x){
  var r=data.rows[d]||{}, auto=!!r.auto;
  var tx=function(id,lab,v){ return fldH(id,lab,v==null?'':v,{ph:'-'}); };
  var nm=function(id,lab,v){ return fldH(id,lab,Math.round(simNum(v)),{num:1}); };
  var ro=function(lab,v){ return '<div class="an"><small>'+lab+'</small><b>'+v+'</b></div>'; };
  var disp=x?'<div class="an-g sim-disp">'+
    ro('Opening',n0(x.opening)+' L')+ro('Stok kapal PPN',n0(x.kapal)+' L')+
    ro('Total terima',n0(x.terima)+' L')+ro('Closing',n0(x.closing)+' L')+
    ro('Coverage',x.cov.toFixed(2).replace('.',',')+' hari · '+x.status)+
    ro('Stock port',n0(x.port)+' L')+ro('Gabungan',n0(x.gab)+' L')+
    ro('Coverage gabungan',x.covGab.toFixed(2).replace('.',',')+' hari · '+x.statusGab)+'</div>':'';
  modal('SIMULASI · '+fdate(d).toUpperCase(),
    '<div class="tf">'+disp+'<div class="tf-g3">'+
    '<div class="field"><label for="seJenis">Jenis data</label><select id="seJenis"'+(auto?' disabled':'')+'><option'+(r.jenis==='Aktual'?' selected':'')+'>Aktual</option><option'+(r.jenis==='Plan'?' selected':'')+'>Plan</option></select></div>'+
    nm('seOpening','Opening stock (L)',(r.opening===''||r.opening==null)&&x?x.opening:r.opening)+
    nm('sePengeluaran','Pengeluaran (L)',r.pengeluaran)+'</div>'+
    '<div class="tf-lb">Kapal PPN</div><div class="tf-g3">'+
    tx('seJadwal','Jadwal loading kapal',r.jadwal)+tx('seKet','Keterangan kapal PPN',r.ketKapal)+tx('seKargoPpn','Kargo / PO PPN',r.kargoPpn)+
    nm('seSandar','Kapal sandar (L)',r.sandar)+nm('seKoreksi','Koreksi stok kapal (L)',r.koreksiKapal)+nm('seKeCk','Ke CK (L)',r.keCk)+
    nm('seSupplyPpn','Supply PPN (L)',r.supplyPpn)+'</div>'+
    '<div class="tf-lb">Supply lain</div><div class="tf-g3">'+
    tx('seKargoSadp','Kargo / PO SADP',r.kargoSadp)+nm('seSupplySadp','Supply SADP (L)',r.supplySadp)+
    nm('seSupplyPwp','Supply PWP (L)',r.supplyPwp)+nm('seSupplyTem','Supply TEM (L)',r.supplyTem)+
    nm('sePengembalian','Pengembalian BIB (L)',r.pengembalian)+nm('seSupplyPpi','Supply PPI (L)',r.supplyPpi)+
    '</div></div>',
    '<button class="btn ghost" data-close>Batal</button><span class="sp"></span><button class="btn" id="seSave">Simpan</button>');
  var md=$('#modalRoot .modal'); if(md) md.classList.add('m-lg');
  if(auto) ['sePengeluaran','seSupplyPpn','seSupplySadp','seSupplyPwp','seSupplyTem','sePengembalian','seSupplyPpi'].forEach(function(id){ var el=$('#'+id); if(el){ el.disabled=true; el.title='Actual otomatis dari penerimaan / SS6'; } });
  $('#seSave').onclick=function(){
    var g=function(id){ var el=$('#'+id); return el?el.value:''; };
    var gn=function(id){ var v=g(id); return v===''? '':simNum(v); };
    data.rows[d]={jenis:g('seJenis'),opening:gn('seOpening'),pengeluaran:gn('sePengeluaran'),
      jadwal:g('seJadwal'),ketKapal:g('seKet'),kargoPpn:g('seKargoPpn'),sandar:gn('seSandar'),
      koreksiKapal:gn('seKoreksi'),keCk:gn('seKeCk'),supplyPpn:gn('seSupplyPpn'),
      kargoSadp:g('seKargoSadp'),supplySadp:gn('seSupplySadp'),supplyPwp:gn('seSupplyPwp'),
      supplyTem:gn('seSupplyTem'),pengembalian:gn('sePengembalian'),supplyPpi:gn('seSupplyPpi')};
    var b=this; b.disabled=true;
    run('apiSimulasiSave',S.token,data).then(function(v){ F.simData=v; closeModal(); toast('Simulasi '+fdate(d)+' tersimpan'); pgSimulasi(); })
      .catch(function(e){ b.disabled=false; fail(e); });
  };
}
function simParamModal(data){
  var p=data.params;
  var f=function(id,lab,v){ return fldH(id,lab,v,{num:1}); };
  modal('PARAMETER SIMULASI','<div class="tf"><div class="tf-g3">'+
    f('spKap','Kapasitas maintank (L)',p.kapasitas)+f('spDead','Deadstock (L)',p.deadstock)+f('spBasis','Basis pemakaian coverage (L/hari)',p.basis)+
    f('spKritis','Batas KRITIS (hari)',p.kritis)+f('spWaspada','Batas WASPADA (hari)',p.waspada)+f('spKapal','Stok awal kapal PPN (L)',p.stokAwalKapal)+
    '</div><div class="tf-lb">Default harian plan</div><div class="tf-g3">'+
    f('spPpn','Supply PPN',p.defPpn)+f('spSadp','Supply SADP',p.defSadp)+f('spPwp','Supply PWP',p.defPwp)+
    f('spTem','Supply TEM',p.defTem)+f('spPeng','Pengembalian BIB',p.defPengembalian)+f('spPpi','Supply PPI',p.defPpi)+
    f('spKeluar','Pengeluaran',p.defPengeluaran)+'</div></div>',
    '<button class="btn ghost" data-close>Batal</button><span class="sp"></span><button class="btn" id="spSave">Simpan parameter</button>');
  $('#spSave').onclick=function(){
    p.kapasitas=num($('#spKap').value); p.deadstock=num($('#spDead').value); p.basis=num($('#spBasis').value);
    p.kritis=num($('#spKritis').value); p.waspada=num($('#spWaspada').value); p.stokAwalKapal=num($('#spKapal').value);
    p.defPpn=num($('#spPpn').value); p.defSadp=num($('#spSadp').value); p.defPwp=num($('#spPwp').value);
    p.defTem=num($('#spTem').value); p.defPengembalian=num($('#spPeng').value); p.defPpi=num($('#spPpi').value);
    p.defPengeluaran=num($('#spKeluar').value);
    run('apiSimulasiSave',S.token,data).then(function(){ closeModal(); toast('Parameter tersimpan'); pgSimulasi(); }).catch(fail);
  };
}
function simForecastUpload(file,data){
  if(!file) return;
  var rd=new FileReader();
  rd.onload=function(e){ try{
    var wb=XLSX.read(new Uint8Array(e.target.result),{type:'array',cellDates:true});
    var sheet=wb.Sheets['Forecast Cuaca']||wb.Sheets[wb.SheetNames[0]];
    var aoa=XLSX.utils.sheet_to_json(sheet,{header:1,defval:'',raw:false});
    var hi=aoa.findIndex(function(r){ return String(r[0]).trim().toLowerCase()==='tanggal'; });
    var rows=aoa.slice(hi+1).filter(function(r){ return String(r[0]||'').trim(); })
      .map(function(r){ return r.slice(0,10).map(function(c){ return String(c==null?'':c).trim(); }); });
    if(!rows.length){ toast('Forecast tidak terbaca, cek formatnya'); return; }
    data.forecast=rows;
    run('apiSimulasiSave',S.token,data).then(function(){ toast('Forecast cuaca tersimpan: '+rows.length+' baris'); pgSimulasi(); }).catch(fail);
  }catch(err){ fail(err); } };
  rd.readAsArrayBuffer(file);
}
function simLineChart(rows,get,mx,refs,fmt,area){
  var W=680,H=190,top=12,left=64,right=10,bot=26,n=rows.length;
  var x=function(i){ return left+(W-left-right)*(n<2?0:i/(n-1)); };
  var y=function(v){ return top+(H-top-bot)*(1-Math.max(0,v)/mx); };
  var o='';
  for(var g=0;g<=4;g++){ var gv=mx*g/4,gy=y(gv);
    o+='<line class="ch-grid" x1="'+left+'" x2="'+(W-right)+'" y1="'+gy+'" y2="'+gy+'"/>'+
       '<text class="ch-ax" x="'+(left-6)+'" y="'+(gy+3)+'" text-anchor="end" font-size="10">'+fmt(gv)+'</text>'; }
  (refs||[]).forEach(function(rf){
    o+='<line x1="'+left+'" x2="'+(W-right)+'" y1="'+y(rf.v)+'" y2="'+y(rf.v)+'" stroke="'+rf.c+'" stroke-width="1.6" stroke-dasharray="7 5"><title>'+esc(rf.name)+': '+fmt(rf.v)+'</title></line>'; });
  var pts=rows.map(function(r,i){ return x(i).toFixed(1)+','+y(get(r)).toFixed(1); }).join(' ');
  if(area) o+='<polygon points="'+left+','+y(0)+' '+pts+' '+x(n-1)+','+y(0)+'" fill="rgba(59,130,246,.18)"/>';
  o+='<polyline points="'+pts+'" fill="none" stroke="#1e3a5f" stroke-width="2.2" stroke-linejoin="round"/>';
  rows.forEach(function(r,i){
    o+='<circle cx="'+x(i)+'" cy="'+y(get(r))+'" r="3" fill="#1e3a5f"><title>'+fdate(r.d)+': '+fmt(get(r))+'</title></circle>';
    if(i%2===0||i===n-1) o+='<text class="ch-ax" x="'+x(i)+'" y="'+(H-6)+'" text-anchor="middle" font-size="10">'+(+r.d.slice(8,10))+'</text>';
  });
  return '<svg viewBox="0 0 '+W+' '+H+'" class="bars" preserveAspectRatio="xMinYMin meet">'+o+'</svg>';
}
function simStackChart(rows){
  var W=680,H=190,top=12,left=64,right=10,bot=26,n=rows.length;
  var parts=[['PPN','#1e3a5f',function(r){return simNum(r.r.supplyPpn);}],
             ['SADP','#3b82a6',function(r){return simNum(r.r.supplySadp);}],
             ['PPI','#f59e0b',function(r){return simNum(r.r.supplyPpi);}],
             ['Pengeluaran','#9333ea',function(r){return r.keluar;}]];
  var mx=1; rows.forEach(function(r){ mx=Math.max(mx,r.terima+r.keluar); });
  var nice=Math.pow(10,Math.floor(Math.log10(mx))); mx=Math.ceil(mx/nice)*nice;
  var bw=(W-left-right)/n, y=function(v){ return top+(H-top-bot)*(1-v/mx); }, o='';
  for(var g=0;g<=4;g++){ var gv=mx*g/4,gy=y(gv);
    o+='<line class="ch-grid" x1="'+left+'" x2="'+(W-right)+'" y1="'+gy+'" y2="'+gy+'"/>'+
       '<text class="ch-ax" x="'+(left-6)+'" y="'+(gy+3)+'" text-anchor="end" font-size="10">'+n0(gv)+'</text>'; }
  rows.forEach(function(r,i){ var bx=left+i*bw+2, acc=0;
    parts.forEach(function(pt){ var v=pt[2](r); if(v<=0) return;
      o+='<rect x="'+bx+'" y="'+y(acc+v)+'" width="'+(bw-5)+'" height="'+(y(acc)-y(acc+v))+'" fill="'+pt[1]+'"><title>'+pt[0]+' '+fdate(r.d)+': '+n0(v)+' L</title></rect>';
      acc+=v; });
    if(i%2===0||i===n-1) o+='<text class="ch-ax" x="'+(bx+(bw-5)/2)+'" y="'+(H-6)+'" text-anchor="middle" font-size="10">'+(+r.d.slice(8,10))+'</text>';
  });
  var leg=parts.map(function(pt){ return '<span><i style="background:'+pt[1]+'"></i>'+pt[0]+'</span>'; }).join('');
  return '<div class="ch-legend">'+leg+'</div><svg viewBox="0 0 '+W+' '+H+'" class="bars" preserveAspectRatio="xMinYMin meet">'+o+'</svg>';
}
function simKalender(rows,m,p){
  var first=new Date(m+'-01T00:00:00Z'), lead=first.getUTCDay();
  var cells='';
  for(var i=0;i<lead;i++) cells+='<div class="sim-cal-x"></div>';
  rows.forEach(function(x){
    cells+='<div class="sim-cal '+x.status.toLowerCase()+'" data-tip="'+fdate(x.d)+' coverage '+x.cov.toFixed(2).replace('.',',')+' hari · '+x.status+'">'+
      '<small>'+(+x.d.slice(8,10))+'</small><b>'+x.cov.toFixed(2).replace('.',',')+'</b></div>';
  });
  return '<div class="card tc"><h3><span>Kalender status coverage maintank (hari)</span></h3>'+
    '<div class="sim-cal-h"><span>MIN</span><span>SEN</span><span>SEL</span><span>RAB</span><span>KAM</span><span>JUM</span><span>SAB</span></div>'+
    '<div class="sim-cal-g">'+cells+'</div>'+
    '<div class="ch-legend" style="margin-top:10px"><span><i style="background:#dc2626"></i>KRITIS &lt; '+simNum(p.kritis)+' hari</span>'+
    '<span><i style="background:#d97706"></i>WASPADA &lt; '+simNum(p.waspada)+' hari</span>'+
    '<span><i style="background:#15803d"></i>AMAN ≥ '+simNum(p.waspada)+' hari</span></div></div>';
}
function simKomposisi(rows,m){
  var v=[['PPN','#1e3a5f','supplyPpn'],['SADP','#3b82a6','supplySadp'],['PWP','#7c3aed','supplyPwp'],
         ['TEM','#14b8a6','supplyTem'],['Pengembalian BIB','#22c55e','pengembalian'],['PPI','#f59e0b','supplyPpi']]
    .map(function(x){ return {name:x[0],color:x[1],total:rows.reduce(function(a,r){return a+simNum(r.r[x[2]]);},0)}; });
  var tot=v.reduce(function(a,x){return a+x.total;},0)||1;
  var acc=0, segs=v.filter(function(x){return x.total>0;}).map(function(x){
    var a0=acc/tot*360; acc+=x.total; var a1=acc/tot*360;
    return x.color+' '+a0.toFixed(1)+'deg '+a1.toFixed(1)+'deg';
  }).join(',');
  var trs=v.map(function(x){
    return '<tr><td><i class="sim-dot" style="background:'+x.color+'"></i>'+x.name+'</td>'+
      '<td class="r num">'+(x.total?n0(x.total):'-')+'</td><td class="r num">'+(x.total/tot*100).toFixed(1).replace('.',',')+'%</td></tr>';
  }).join('');
  return '<div class="card tc"><h3><span>Komposisi penerimaan '+monthName(m)+'</span></h3>'+
    '<div class="sim-komp"><div class="tbl-wrap"><table class="dense"><thead><tr><th>Vendor</th><th class="r">Total (L)</th><th class="r">Porsi</th></tr></thead>'+
    '<tbody>'+trs+'<tr><td><b>TOTAL</b></td><td class="r num"><b>'+n0(tot)+'</b></td><td class="r num"><b>100,0%</b></td></tr></tbody></table></div>'+
    '<div class="sim-donut" style="background:conic-gradient('+segs+')"><div>'+n0(tot)+'<small>L</small></div></div></div></div>';
}
function simAgenda(rows,minus){
  var items=rows.filter(function(x){ return (x.r.jadwal||'').trim()||(x.r.ketKapal||'').trim(); });
  var trs=items.map(function(x){
    var txt=[x.r.jadwal,x.r.ketKapal].filter(function(t){return (t||'').trim();}).join(' | ');
    return '<tr><td class="nowrap"><b>'+fdate(x.d)+'</b></td><td>'+esc(txt)+'</td></tr>';
  }).join('');
  return '<div class="card tc"><h3><span>Agenda kapal &amp; catatan</span></h3>'+
    '<div class="tbl-wrap"><table class="dense"><tbody>'+(trs||'<tr><td class="empty">Belum ada agenda kapal</td></tr>')+'</tbody></table></div>'+
    '<div class="sim-note '+(minus?'bad':'ok')+'">'+(minus
      ? 'Stok kapal PPN minus mulai '+fdate(minus.d)+'. Rencana supply PPN melebihi stok kapal.'
      : 'Stok kapal PPN mencukupi rencana supply PPN sepanjang periode simulasi.')+'</div></div>';
}
function pgDashSimulasi(){
  var el=$('#page'); if(!el) return;
  el.innerHTML='<div class="page-h"><h2>Dashboard Simulasi Maintank</h2></div><div id="dsSim"><div class="empty">Memuat…</div></div>';
  dashSimulasi();
}
function dashSimulasi(){
  var el=$('#dsSim'); if(!el) return;
  runC('apiSimulasi',S.token).then(function(data){
    var m=fuMonth(), rows=simCompute(data,m), p=data.params||{};
    var lastA=rows.filter(function(x){return x.d<=fuPrevDay(fuToday());}).pop()||rows[0];
    if(!lastA){ el.innerHTML=''; return; }
    var first=rows[0], last=rows[rows.length-1];
    var kritis=rows.filter(function(x){return x.status==='KRITIS';}).length;
    var waspada=rows.filter(function(x){return x.status==='WASPADA';}).length;
    var low=rows.reduce(function(a,x){ return !a||x.cov<a.cov?x:a; },null);
    var avg=rows.length?rows.reduce(function(a,x){return a+x.cov;},0)/rows.length:0;
    var totIn=rows.reduce(function(a,x){return a+x.terima;},0);
    var totOut=rows.reduce(function(a,x){return a+x.keluar;},0);
    /* satu sumber: aktual dan rencana/proyeksi dipisah; total sebulan bukan angka utama aktual */
    var isAkt=function(x){ return String(x.r.jenis||'').toLowerCase()==='aktual'||x.d<fuToday(); };
    var aktIn=rows.filter(isAkt).reduce(function(a,x){return a+x.terima;},0), aktOut=rows.filter(isAkt).reduce(function(a,x){return a+x.keluar;},0);
    var lastAktD=(rows.filter(isAkt).pop()||{}).d||'';
    var minus=rows.filter(function(x){return x.kapal<0;})[0];
    var kap=simNum(p.kapasitas), dead=simNum(p.deadstock);
    var mxC=Math.max(kap,Math.max.apply(null,rows.map(function(x){return x.closing;})))*1.05;
    var mxCov=Math.max(4,Math.max.apply(null,rows.map(function(x){return x.cov;})))*1.1;
    var lab=rows.map(function(x){return String(+x.d.slice(8,10));});
    var chKapal=svgBars(lab,[{name:'Stok kapal PPN',color:'#1e3a5f',vals:rows.map(function(x){return Math.max(0,x.kapal);})}],{noLegend:1});
    el.innerHTML='<div class="sec-l">Simulasi Maintank<small>'+monthName(m)+'</small></div>'+
      '<div class="card sim-pos"><span>Posisi per tanggal <b>'+fdate(lastA.d)+'</b></span>'+
      '<span>Closing <b>'+n0(lastA.closing)+' L</b></span>'+
      '<span title="Closing maintank − deadstock '+n0(dead)+' L ÷ basis '+n0(simNum(p.basis))+' L/hari; KRITIS &lt;'+esc(p.kritis)+' · WASPADA &lt;'+esc(p.waspada)+' hari">Coverage proyeksi maintank <b>'+lastA.cov.toFixed(2).replace('.',',')+' hari</b></span>'+
      '<span>Status '+simStatusChip(lastA.status)+'</span>'+
      '<span>Stok kapal PPN <b>'+n0(lastA.kapal)+' L</b></span></div>'+
      '<div class="kpis k4">'+
      kpiU('Opening stock 1 '+monthName(m).split(' ')[0],n0(first.opening),'L','utilisasi akhir hari 1: '+(first.util*100).toFixed(1).replace('.',',')+'%')+
      kpiU('Closing stock akhir periode',n0(last.closing),'L','proyeksi per '+fdate(last.d))+
      kpiU('Penerimaan aktual s/d '+(lastAktD?sdate(lastAktD):'-'),n0(aktIn),'L','quantity flow vendor · rencana s/d akhir bulan '+n0(totIn-aktIn)+' L · total sebulan (aktual+rencana) '+n0(totIn)+' L')+
      kpiU('Pengeluaran aktual s/d '+(lastAktD?sdate(lastAktD):'-'),n0(aktOut),'L','SS6 · rencana s/d akhir bulan '+n0(totOut-aktOut)+' L · total sebulan (aktual+rencana) '+n0(totOut)+' L')+'</div>'+
      '<div class="kpis k4">'+
      kpiU('Rata-rata coverage proyeksi maintank',avg.toFixed(2).replace('.',','),'hari','akhir periode: '+last.cov.toFixed(2).replace('.',',')+' hari · bukan coverage stok administrasi Dashboard')+
      kpiU('Coverage proyeksi terendah',low.cov.toFixed(2).replace('.',','),'hari','terjadi pada '+fdate(low.d),low.status==='KRITIS'?'bad':'warn')+
      kpiU('Hari status KRITIS',String(kritis),'hari','hari status WASPADA: '+waspada,kritis?'bad':'ok')+
      kpiU('Stok kapal PPN minus mulai',minus?fdate(minus.d):'Tidak ada','','sisa stok kapal akhir: '+n0(last.kapal)+' L',minus?'bad':'ok')+'</div>'+
      '<div class="cc-grid">'+
      uiCC('Closing stock maintank vs kapasitas (L)','','<span class="ch-legend"><span><i style="background:#93c5fd"></i>Closing stock</span><span><i style="background:#374151"></i>Kapasitas</span><span><i style="background:#dc2626"></i>Deadstock</span></span>',
        simLineChart(rows,function(x){return x.closing;},mxC,[{v:kap,c:'#374151',name:'Kapasitas'},{v:dead,c:'#dc2626',name:'Deadstock'}],function(v){return n0(v);},1))+
      uiCC('Coverage maintank (hari) vs ambang status','','<span class="ch-legend"><span><i style="background:#1e3a5f"></i>Coverage</span><span><i style="background:#dc2626"></i>Batas kritis</span><span><i style="background:#d97706"></i>Batas waspada</span></span>',
        simLineChart(rows,function(x){return x.cov;},mxCov,[{v:simNum(p.kritis),c:'#dc2626',name:'Batas kritis'},{v:simNum(p.waspada),c:'#d97706',name:'Batas waspada'}],function(v){return v.toFixed(1).replace('.',',');},0))+
      uiCC('Penerimaan harian per vendor vs pengeluaran (L)','','',simStackChart(rows))+
      uiCC('Simulasi stok kapal PPN (L)','','',chKapal)+
      '</div>'+simKalender(rows,m,p)+simKomposisi(rows,m)+simAgenda(rows,minus);
  }).catch(function(){ el.innerHTML=''; });
}


/* ===== LAPORAN FUEL (Opening Stock) ===== */
function lapSeed(){ return {kapal:[
 {supplier:'PPN',nama:'Royal Rey 3001',warna:'🟢',kap:'2.800',normal:'1.800',start:'-',plan:'24 Des 2026',cargo:'1.800',sisa:'-',port:'-'},
 {supplier:'PPN',nama:'King Ocean',warna:'🔵',kap:'2.500',normal:'1.500',start:'21 Desember 2026',plan:'-',cargo:'1.500 (B0)',sisa:'1.490',port:'929'},
 {supplier:'PPN',nama:'Ocean Brave',warna:'🔴',kap:'3.500',normal:'2.100',start:'-',plan:'On Proses Sailing to IBT (22 Desember 2026)',cargo:'2.100',sisa:'-',port:'-'},
 {supplier:'PPI',nama:'OB.Coastway 20100',warna:'🔴',kap:'3.000',normal:'',start:'-',plan:'Waiting PO',cargo:'-',sisa:'-',port:'-'}],
 planOrder:{PPN:'600',SADP:'60',PPI:'',PWP:'',BIB:''}}; }
/* Input manual kapal/plan order dalam KL, tampil liter penuh (x1000 sekali).
   Data lama yang sudah tersimpan sebagai liter (>=10000) tidak dikali lagi. */
/* Hanya angka di depan yang dihitung; sisanya catatan dan tetap ditampilkan,
   mis. "1576 (EST STOCK AKHIR 1274 KL)". Satuan L yang ditulis jelas tidak dikali. */
function lapBaca(v){ var s=String(v==null?'':v).trim(), m=s.match(/^([0-9][0-9.,]*)\s*(KL|L|LITER)?(?![A-Za-z0-9])\s*(.*)$/i);
  if(!m) return {n:0,ket:/^(-+\s*(L|KL)?|stock empty)?$/i.test(s)?'':s};
  var n=simNum(m[1].replace(/[.,]+$/,'')), u=(m[2]||'').toUpperCase(); return {n:u&&u!=='KL'?n:n>=10000?n:n*1000,ket:m[3]}; }
function lapL(v){ return lapBaca(v).n; }
function lapFmt(v,kosong){ var b=lapBaca(v), nol=kosong==null?'- L':kosong; return b.n?n0(b.n)+' L'+(b.ket?' '+b.ket:''):(b.ket||nol); }
var LAP_KOSONG='Stock Empty';
function lapNorm(man){ if(!man||!man.kapal) return man; var seed=lapSeed().kapal;
  man.kapal.forEach(function(k){ ['kap','normal','cargo','sisa','port'].forEach(function(f){
      var b=lapBaca(k[f]), m=String(k[f]==null?'':k[f]).match(/^\s*([0-9][0-9.,]*)/); if(!m||simNum(m[1])<10000) return;
      k[f]=String(b.n/1000).replace('.',',')+(b.ket?' '+b.ket:''); });
    var sd=seed.filter(function(x){return x.nama===k.nama;})[0];
    if(sd){ if(simNum(k.kap)<=10) k.kap=sd.kap; if(k.normal&&simNum(k.normal)<=10) k.normal=sd.normal; } });
  if(man.planOrder) Object.keys(man.planOrder).forEach(function(v){ var n=simNum(man.planOrder[v]);
    if(n>=10000) man.planOrder[v]=String(n/1000).replace('.',','); });
  return man; }
function lapFuel(sel){
  sel=sel||{}; sel={tanggal:sel.tanggal||fuToday(),shift:sel.shift===2?2:1,
    jenis:sel.jenis==='CLOSING'?'CLOSING':'OPENING'};
  run('apiLaporanFuel',S.token,sel).then(function(R){
    var base=lapNorm(R.manual||lapSeed());
    var snapKey=R.tanggal+'|'+R.shift+'|'+R.jenis;
    var snap=base.snapshots&&base.snapshots[snapKey];
    var asal=snap||lapSebelum(base.snapshots,snapKey)||base;   // slot baru melanjutkan kapal & plan order laporan sebelumnya
    var man=lapNorm({kapal:JSON.parse(JSON.stringify(asal.kapal||base.kapal)),
      planOrder:JSON.parse(JSON.stringify(asal.planOrder||base.planOrder||{})),
      snapshots:base.snapshots||{}});
    /* Stok otomatis dari sounding; yang disimpan hanya bila memang diketik. Snapshot lama tanpa
       tanda manual diabaikan, karena dulu Opening bisa berisi angka Closing. */
    var auto={mt:Math.round(R.stock.mt),fs10:Math.round(R.stock.fs10),ft:Math.round(R.stock.ft)}, stockAsal='';
    if(R.jenis==='OPENING'&&R.stockDari){ var cl=(base.snapshots||{})[R.stockDari.tanggal+'|'+R.stockDari.shift+'|CLOSING'];
      if(cl&&cl.stock&&cl.stock.manual){ auto=lapStok(cl.stock); stockAsal='closing'; } }
    var stockManual=!!(snap&&snap.stock&&snap.stock.manual), kotor=false;
    R.stock=stockManual?lapStok(snap.stock):lapStok(auto);
    var jenisLab=R.jenis==='CLOSING'?'Closing':'Opening';
    var pen={}; R.pen.forEach(function(r){ var v=/PPN|PERTAMINA/.test(r.v||'')?'PPN':/SADP/.test(r.v||'')?'SADP':/PPI/.test(r.v||'')?'PPI':(r.v||'LAINNYA');
      pen[v]=pen[v]||{1:0,2:0}; pen[v][r.shift]=(pen[v][r.shift]||0)+r.q; });
    var fld=function(i,k,lab){ return '<div class="field"><label>'+lab+'</label><input data-lap="'+i+':'+k+'" value="'+esc(man.kapal[i][k]||'')+'"></div>'; };
    var cards=man.kapal.map(function(k,i){
      return '<div style="border:1px solid var(--line);border-radius:10px;padding:12px;margin-bottom:10px"><b>'+esc(k.warna+' '+k.nama)+'</b>'+
      '<div class="tf-g3" style="margin-top:8px">'+fld(i,'supplier','Supplier')+fld(i,'nama','Nama kapal')+fld(i,'warna','Warna status')+
      fld(i,'kap','Kapasitas (KL, tampil L)')+fld(i,'normal','Normal (KL, tampil L)')+fld(i,'port','Stock port (KL, tampil L)')+
      fld(i,'start','Start penyaluran')+fld(i,'plan','Plan loading')+fld(i,'cargo','Stock cargo PPA (KL, tampil L)')+fld(i,'sisa','Sisa stock (KL, tampil L)')+'</div>'+
      '<button type="button" class="btn sm ghost" data-lap-del="'+i+'">Hapus kapal</button></div>'; }).join('');
    var po=['PPN','SADP','PPI','PWP','BIB'].map(function(v){
      return '<div class="field"><label>Plan order '+v+' (KL, tampil L)</label><input data-lap-po="'+v+'" value="'+esc((man.planOrder||{})[v]||'')+'"></div>'; }).join('');
    var stockFld=function(k,lab){ return '<div class="field"><label>'+lab+'</label><input data-lap-stock="'+k+'" type="number" value="'+Math.round(R.stock[k]||0)+'"></div>'; };
    modal('LAPORAN FUEL · '+jenisLab.toUpperCase()+' STOCK SHIFT '+R.shift,
      '<div class="tf"><div class="tf-g3">'+
      '<div class="field"><label>Tanggal</label><input id="lapTanggal" type="date" value="'+R.tanggal+'"></div>'+
      '<div class="field"><label>Shift</label><select id="lapShift"><option value="1"'+(R.shift===1?' selected':'')+'>Shift 1</option><option value="2"'+(R.shift===2?' selected':'')+'>Shift 2</option></select></div>'+
      '<div class="field"><label>Jenis laporan</label><select id="lapJenis"><option value="OPENING"'+(R.jenis==='OPENING'?' selected':'')+'>Opening</option><option value="CLOSING"'+(R.jenis==='CLOSING'?' selected':'')+'>Closing</option></select></div></div>'+
      '<div class="tf-lb" style="margin-top:14px">Stock '+jenisLab+' Shift '+R.shift+' (L)</div><div class="tf-g3">'+
      stockFld('fs10','FS 10')+stockFld('mt','Maintank')+stockFld('ft','Fuel Truck')+'</div><div id="lapStokInfo" style="font-size:13px;margin-top:6px"></div>'+
      '<div class="tf-lb" style="margin-top:14px">Kapal (stock port & plan kapal)</div>'+cards+
      '<button type="button" class="btn ghost" id="lapAdd">+ Tambah kapal</button>'+
      '<div class="tf-lb" style="margin-top:14px">Plan order '+fdate(lapPlanTgl(R))+'</div><div class="tf-g3">'+po+'</div>'+
      '<div class="tf-lb" style="margin-top:14px">Fuel Supply Achievement</div><div id="lapAch"></div>'+
      '<div class="tf-lb" style="margin-top:14px">Pratinjau teks WA</div><textarea id="lapTxt" rows="16" style="width:100%;font-family:monospace;font-size:12px"></textarea></div>',
      '<span class="sp"></span><button class="btn ghost" id="lapSave">Simpan</button><button class="btn ghost" id="lapCopy">Salin Teks</button><button class="btn" id="lapFoto">Unduh Foto</button>');
    var md=$('#modalRoot .modal'); if(md) md.classList.add('m-lg');
    var read=function(){
      document.querySelectorAll('[data-lap]').forEach(function(inp){ var a=inp.dataset.lap.split(':'); man.kapal[+a[0]][a[1]]=inp.value; });
      man.planOrder=man.planOrder||{};
      document.querySelectorAll('[data-lap-po]').forEach(function(inp){ man.planOrder[inp.dataset.lapPo]=inp.value; });
      document.querySelectorAll('[data-lap-stock]').forEach(function(inp){ R.stock[inp.dataset.lapStock]=+inp.value||0; });
      man.snapshots=man.snapshots||{};
      man.snapshots[snapKey]={kapal:JSON.parse(JSON.stringify(man.kapal)),
        planOrder:JSON.parse(JSON.stringify(man.planOrder)),
        stock:stockManual?{mt:R.stock.mt,fs10:R.stock.fs10,ft:R.stock.ft,manual:true}:null};
      return man; };
    var stokInfo=function(){ var miss=stockAsal?[]:(R.tanpaSounding||[]), dr=R.stockDari;
      var src=stockAsal?'Mengikuti Closing yang sudah dikoreksi':'Aktual sounding';
      $('#lapStokInfo').innerHTML=(stockManual?'<b>Stok diketik manual.</b> Angka sounding: FS 10 '+n0(auto.fs10)+' · Maintank '+n0(auto.mt)+' · Fuel Truck '+n0(auto.ft)+
          ' <button type="button" class="btn sm ghost" id="lapStokAuto">Pakai angka sounding</button>'
        :src+(dr?' · '+fdate(dr.tanggal)+' Shift '+dr.shift:''))+
        (miss.length&&!stockManual?'<div style="color:#b45309;font-weight:700">Belum ada sounding: '+esc(miss.join(', '))+'. Sementara memakai stok administrasi, lengkapi soundingnya sebelum laporan dikirim.</div>':'');
      var b=document.getElementById('lapStokAuto'); if(b) b.onclick=function(){ stockManual=false; kotor=true; R.stock=lapStok(auto);
        document.querySelectorAll('[data-lap-stock]').forEach(function(inp){ inp.value=R.stock[inp.dataset.lapStock]; }); stokInfo(); draw(); }; };
    /* pilihan baru dibaca SEBELUM modal ditutup: sesudah closeModal() elemennya hilang dan selalu jatuh ke Opening Shift 1 */
    var gantiSlot=function(){ var tuju={tanggal:$('#lapTanggal').value||R.tanggal,shift:+$('#lapShift').value===2?2:1,jenis:$('#lapJenis').value};
      var buka=function(){ closeModal(); lapFuel(tuju); };
      if(!kotor) return buka();
      run('apiLaporanFuelSave',S.token,read()).then(buka).catch(function(e){
        $('#lapTanggal').value=R.tanggal; $('#lapShift').value=String(R.shift); $('#lapJenis').value=R.jenis; fail(e); }); };
    ['lapTanggal','lapShift','lapJenis'].forEach(function(id){ $('#'+id).onchange=gantiSlot; });
    var draw=function(){ $('#lapTxt').value=lapText(R,read(),pen);
      var ach=['PPN','SADP','PPI','PWP','BIB'].map(function(v){ var ord=lapL((man.planOrder||{})[v]);
        var act=pen[v]?(pen[v][1]||0)+(pen[v][2]||0):0;
        return '<tr><td><b>'+v+'</b></td><td class="r num">'+(ord?n0(ord):'-')+'</td><td class="r num">'+n0(act)+'</td><td class="r num">'+(ord?Math.round(act/ord*100)+'%':'-')+'</td></tr>'; }).join('');
      var anyOrd=['PPN','SADP','PPI','PWP','BIB'].some(function(v){return simNum((man.planOrder||{})[v]);});
      $('#lapAch').innerHTML=anyOrd?'<div class="tbl-wrap"><table class="dense"><thead><tr><th>Vendor</th><th>Plan order (L)</th><th>Aktual penerimaan (L)</th><th>Achievement</th></tr></thead><tbody>'+ach+'</tbody></table></div>':'<div class="empty">Plan order belum diisi</div>'; };
    document.querySelectorAll('[data-lap],[data-lap-po],[data-lap-stock]').forEach(function(inp){ inp.oninput=function(){ kotor=true; if(inp.dataset.lapStock){ stockManual=true; read(); stokInfo(); } draw(); }; });
    document.querySelectorAll('[data-lap-del]').forEach(function(b){ b.onclick=function(){ read(); man.kapal.splice(+b.dataset.lapDel,1);
      run('apiLaporanFuelSave',S.token,man).then(function(){ closeModal(); lapFuel(sel); }).catch(fail); }; });
    $('#lapAdd').onclick=function(){ read(); man.kapal.push({supplier:'PPN',nama:'Kapal baru',warna:'🔴',kap:'',normal:'',start:'-',plan:'-',cargo:'-',sisa:'-',port:'-'});
      run('apiLaporanFuelSave',S.token,man).then(function(){ closeModal(); lapFuel(sel); }).catch(fail); };
    $('#lapSave').onclick=function(){ run('apiLaporanFuelSave',S.token,read()).then(function(){ kotor=false; toast('Laporan '+jenisLab+' Shift '+R.shift+' tersimpan'); draw(); }).catch(fail); };
    $('#lapCopy').onclick=function(){ read(); var t=lapText(R,man,pen);
      run('apiLaporanFuelSave',S.token,man).catch(function(){});
      if(navigator.clipboard) navigator.clipboard.writeText(t).then(function(){ toast('Laporan tersalin, tinggal paste ke WA'); });
      else { $('#lapTxt').select(); document.execCommand('copy'); toast('Laporan tersalin'); } };
    $('#lapFoto').onclick=function(){ read(); run('apiLaporanFuelSave',S.token,man).catch(function(){}); lapFoto(R,man,pen); };
    stokInfo(); draw();
  }).catch(fail);
}
function lapStok(s){ return {mt:+s.mt||0,fs10:+s.fs10||0,ft:+s.ft||0}; }
/* snapshot terakhir sebelum slot ini (urut tanggal, shift, Opening lalu Closing) */
function lapSebelum(snaps,key){ var u=function(k){ var a=k.split('|'); return a[0]+a[1]+(a[2]==='CLOSING'?'2':'1'); };
  var L=Object.keys(snaps||{}).filter(function(k){ return u(k)<u(key)&&snaps[k]&&(snaps[k].kapal||[]).length; }).sort(function(a,b){ return u(a)<u(b)?-1:1; });
  return L.length?snaps[L[L.length-1]]:null; }
/* plan order di Closing Shift 2 adalah rencana besok, laporan lain rencana hari itu */
function lapPlanTgl(R){ var t=R.tanggal||R.today; if(R.jenis!=='CLOSING'||R.shift!==2) return t;
  var d=new Date(t+'T00:00:00Z'); d.setUTCDate(d.getUTCDate()+1); return d.toISOString().slice(0,10); }
function lapCalc(R,man){
  var tot=R.stock.mt+R.stock.fs10+R.stock.ft;
  var port=man.kapal.reduce(function(a,k){ return a+lapL(k.port); },0);
  var cov=function(v){ return (v/(R.basis||680000)).toFixed(1).replace('.',','); };
  return {tot:tot,port:port,gab:tot+port,covP:cov(tot),covPort:cov(port),covGab:cov(tot+port)};
}
function lapText(R,man,pen){
  var c=lapCalc(R,man), HARI=['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
  var dstr=function(d){ return HARI[new Date(d+'T00:00:00Z').getUTCDay()]+', '+baTgl(new Date(d+'T00:00:00Z')); };
  var sup=function(v){ var p=pen[v]||{1:0,2:0}; return p; };
  var sub=function(sh){ return ['SADP','PPN','PPI'].reduce(function(a,v){ return a+(sup(v)[sh]||0); },0); };
  var kl=function(v){ return lapFmt(v); };
  var D=function(x,d){ return x===''||x==null?'-':String(+(+x).toFixed(d==null?2:d)).replace('.',','); };
  var L=function(v){ return lapFmt(v); };
  var poTot=['PPN','SADP','PPI','PWP','BIB'].reduce(function(a,v){ return a+lapL((man.planOrder||{})[v]); },0);
  var portSup=function(v){ var ks=man.kapal.filter(function(k){return k.supplier===v;});
    var st=ks.reduce(function(a,k){return a+lapL(k.port);},0);
    return '⚓ '+v+'\n'+ks.map(function(k){ return '* '+k.nama+' : '+lapFmt(k.port,LAP_KOSONG); }).join('\n')+
      '\n🧮 Subtotal '+v+' : '+(st?n0(st)+' L':LAP_KOSONG)+'\n'; };
  var planSup=function(v){ var ks=man.kapal.filter(function(k){return k.supplier===v;}); if(!ks.length) return '';
    return '⚓ #'+v+'#\n'+ks.map(function(k){
      return k.warna+' '+k.nama+' (Kap. '+L(k.kap)+(k.normal?' | Normal '+L(k.normal):'')+')\n'+
      '   📍 Start Penyaluran : '+k.start+'\n   📍 Plan Loading : '+k.plan+'\n'+
      '   📍 Stock Cargo PPA : '+lapFmt(k.cargo,LAP_KOSONG)+'\n   📍 Sisa Stock : '+lapFmt(k.sisa,LAP_KOSONG); }).join('\n\n')+'\n'; };
  var jenisLab=R.jenis==='CLOSING'?'Closing':'Opening', JENIS=jenisLab.toUpperCase();
  var penLab=R.penDate===R.yest&&R.jenis==='OPENING'&&R.shift===1?'PENERIMAAN KEMARIN':'PENERIMAAN';
  var penBagian=(R.penShifts||[1,2]).map(function(sh){
    return (sh===1?'☀️ Shift 1':'🌙 Shift 2')+'\n'+
      ['SADP','PPN','PPI'].map(function(v){ return '* '+v+' : '+n0(sup(v)[sh]||0)+' L'; }).join('\n')+
      '\n🧮 Subtotal : '+n0(sub(sh))+' L'; }).join('\n\n');
  var penTot=(R.penShifts||[1,2]).reduce(function(a,sh){ return a+sub(sh); },0);
  return JENIS+' STOCK FUEL PPA - BIB\n📅 '+dstr(R.tanggal||R.today)+' | Shift '+R.shift+'\n━━━━━━━━━━━━━━━━━\n'+
  '📦 '+JENIS+' STOCK PPA SHIFT '+R.shift+'\n⛽ FS 10 = '+n0(R.stock.fs10)+' L\n🛢️ MAINTANK = '+n0(R.stock.mt)+' L\n🚛 FUEL TRUCK = '+n0(R.stock.ft)+' L\n'+
  '🛢️ Total Stock PPA : '+n0(c.tot)+' L\n⏱️ Cover Day PPA : ± '+c.covP+' Hari\n━━━━━━━━━━━━━━━━━━\n🏭 STOCK PORT\n\n'+
  portSup('PPN')+'\n'+portSup('PPI')+'\n📍 Total Stock Port : '+n0(c.port)+' L\n⏱️ Cover Day Port : ± '+c.covPort+' Hari\n━━━━━━━━━━━━━━━━━━\n'+
  '🧮 TOTAL GABUNGAN (TOTAL PPA + PORT)\n🛢️ Total Stock : '+n0(c.gab)+' L\n⏱️ Cover Day : ± '+c.covGab+' Hari\n━━━━━━━━━━━━━━━━━\n'+
  '🚢 PLAN KAPAL\nℹ️ Alokasi cargo normal PPA = 60% kapasitas\n\n'+planSup('PPN')+'\n'+planSup('PPI')+
  '━━━━━━━━━━━━━━━━━━\n📊 '+penLab+'\n📆 '+dstr(R.penDate||R.yest)+'\n\n'+penBagian+'\n'+
  '✅ TOTAL PENERIMAAN : '+n0(penTot)+' L\n━━━━━━━━━━━━━━━━\n📝 PLAN ORDER\n📆 '+dstr(lapPlanTgl(R))+'\n'+
  ['PPN','SADP','PPI','PWP','BIB'].map(function(v){ return '* '+v+' : '+kl((man.planOrder||{})[v]); }).join('\n')+
  '\n📌 Total Plan Order : '+n0(poTot)+' L\n━━━━━━━━━━━━━━━━\n\n🙏🏻 Terima kasih 🙏🏻\n🔥 Synergy To Be Number One 🔥';
}
function lapFoto(R,man,pen){
  var c=lapCalc(R,man);
  var row=function(a,b,bold){ return '<tr style="'+(bold?'background:#eef2f7;font-weight:800;':'border-bottom:1px solid #e5e7eb')+'"><td style="padding:6px">'+a+'</td><td style="padding:6px;text-align:right">'+b+'</td></tr>'; };
  var kapal=man.kapal.map(function(k){
    return '<tr style="border-bottom:1px solid #e5e7eb"><td style="padding:6px">'+esc(k.warna+' '+k.nama)+' ('+esc(k.supplier)+')<br><span style="color:#555">Kap. '+(lapL(k.kap)?n0(lapL(k.kap))+' L':'-')+(k.normal?' · Normal '+n0(lapL(k.normal))+' L':'')+'</span></td>'+
    '<td style="padding:6px">'+esc(k.start)+'</td><td style="padding:6px">'+esc(k.plan)+'</td><td style="padding:6px;text-align:right">'+esc(lapFmt(k.cargo,LAP_KOSONG))+'</td><td style="padding:6px;text-align:right">'+esc(lapFmt(k.sisa,LAP_KOSONG))+'</td></tr>'; }).join('');
  var sup=function(v){ return pen[v]||{1:0,2:0}; };
  var jenisLab=R.jenis==='CLOSING'?'Closing':'Opening', JENIS=jenisLab.toUpperCase();
  var penLab=R.penDate===R.yest&&R.jenis==='OPENING'&&R.shift===1?'PENERIMAAN KEMARIN':'PENERIMAAN';
  var html='<div xmlns="http://www.w3.org/1999/xhtml" style="font-family:Calibri,Arial,sans-serif;background:#fff;color:#111;width:860px;font-size:15px">'+
  '<img src="'+BA_LH.h+'" style="width:860px;display:block"/><div style="padding:18px 26px">'+
  '<div style="display:flex;justify-content:space-between;border-bottom:3px solid #123a5f;padding-bottom:8px"><div style="font-size:24px;font-weight:800">'+JENIS+' STOCK FUEL PPA - BIB</div><div style="text-align:right">'+esc(fdate(R.tanggal||R.today))+'<br/><b>Shift '+R.shift+'</b></div></div>'+
  '<div style="font-weight:800;color:#123a5f;margin:16px 0 6px">'+JENIS+' STOCK PPA SHIFT '+R.shift+'</div><table style="width:100%;border-collapse:collapse">'+
  row('FS 10',n0(R.stock.fs10)+' L')+row('Maintank',n0(R.stock.mt)+' L')+row('Fuel Truck',n0(R.stock.ft)+' L')+
  row('Total Stock PPA · Cover Day ±'+c.covP+' Hari',n0(c.tot)+' L',1)+'</table>'+
  '<div style="font-weight:800;color:#123a5f;margin:16px 0 6px">STOCK PORT</div><table style="width:100%;border-collapse:collapse">'+
  man.kapal.map(function(k){ return row(esc(k.supplier)+' · '+esc(k.nama),esc(lapFmt(k.port,LAP_KOSONG))); }).join('')+
  row('Total Stock Port · Cover Day ±'+c.covPort+' Hari',n0(c.port)+' L',1)+'</table>'+
  '<div style="background:#123a5f;color:#fff;font-weight:800;padding:10px;margin-top:12px;display:flex;justify-content:space-between"><span>TOTAL GABUNGAN (PPA + PORT) · Cover ±'+c.covGab+' Hari</span><span>'+n0(c.gab)+' L</span></div>'+
  '<div style="font-weight:800;color:#123a5f;margin:16px 0 6px">PLAN KAPAL · Alokasi cargo normal PPA = 60% kapasitas</div>'+
  '<table style="width:100%;border-collapse:collapse"><tr style="background:#eef2f7;text-align:left"><th style="padding:6px">Kapal</th><th style="padding:6px">Start Penyaluran</th><th style="padding:6px">Plan Loading</th><th style="padding:6px;text-align:right">Stock Cargo</th><th style="padding:6px;text-align:right">Sisa</th></tr>'+kapal+'</table>'+
  '<div style="display:flex;gap:18px;margin-top:16px"><div style="flex:1.2"><div style="font-weight:800;color:#123a5f;margin-bottom:6px">'+penLab+' · '+esc(fdate(R.penDate||R.yest))+'</div>'+
  '<table style="width:100%;border-collapse:collapse"><tr style="background:#eef2f7"><th style="padding:6px;text-align:left">Supplier</th><th style="padding:6px;text-align:right">Shift 1</th><th style="padding:6px;text-align:right">Shift 2</th></tr>'+
  ['SADP','PPN','PPI'].map(function(v){ return '<tr style="border-bottom:1px solid #e5e7eb"><td style="padding:6px">'+v+'</td><td style="padding:6px;text-align:right">'+n0(sup(v)[1]||0)+' L</td><td style="padding:6px;text-align:right">'+n0(sup(v)[2]||0)+' L</td></tr>'; }).join('')+'<tr style="background:#eef2f7;font-weight:800"><td style="padding:6px">Total Penerimaan</td><td style="padding:6px;text-align:right" colspan="2">'+n0(['SADP','PPN','PPI'].reduce(function(a,v){return a+(R.penShifts||[1,2]).reduce(function(x,sh){return x+(sup(v)[sh]||0);},0);},0))+' L</td></tr></table></div>'+
  '<div style="flex:1"><div style="font-weight:800;color:#123a5f;margin-bottom:6px">PLAN ORDER · '+esc(fdate(lapPlanTgl(R)))+'</div>'+
  '<table style="width:100%;border-collapse:collapse">'+['PPN','SADP','PPI','PWP','BIB'].map(function(v){ var x=(man.planOrder||{})[v]; return row(v,lapFmt(x)); }).join('')+row('Total Plan Order',n0(['PPN','SADP','PPI','PWP','BIB'].reduce(function(a,v){return a+lapL((man.planOrder||{})[v]);},0))+' L',1)+'</table></div></div>'+
  '</div><img src="'+BA_LH.f+'" style="width:860px;display:block"/></div>';
  var w=window.open('','_blank'); if(!w){ toast('Pop-up diblokir browser'); return; }
  w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>'+jenisLab+' Stock Shift '+R.shift+' '+(R.tanggal||R.today)+'</title><style>@page{size:A4 portrait;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0}@media print{body{background:#fff!important}body>div{width:210mm!important}body>div img{width:210mm!important}}</style></head><body style="margin:0;background:#7d8590">'+html+'</body></html>'); w.document.close(); baPrintWin(w);
  toast('Foto laporan terbuka, simpan sebagai PDF/gambar dari menu cetak');
}

/* ===== RKB FUEL ===== */
var RKB_ROM=['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'];
function rkbNo(x){ var m=+(x.tgl||'').slice(5,7)||1, y=(x.tgl||'').slice(0,4);
  return String(x.no).padStart(5,'0')+'/SCM-FUEL/'+RKB_ROM[m-1]+'/RKB/'+y; }
function rkbPending(x){ return x.approval==='MENUNGGU'; }
function rkbHist(x,aksi,ke){ x.hist=x.hist||[]; x.hist.push({t:new Date().toISOString(),aksi:aksi,oleh:(S.user&&S.user.name)||'',ke:ke||''}); }
function rkbStatus(x){
  if(rkbPending(x)) return 'MENUNGGU APPROVAL';
  if(x.approval==='DITOLAK') return 'DITOLAK GL';
  var done=x.items.every(function(it){ return (Number(it.terima)||0)>=(Number(it.qty)||0); });
  if(done) return 'CLOSE';
  if(x.items.some(function(it){ return (Number(it.terima)||0)>0; })) return 'OUTSTANDING';
  return x.items.some(function(it){ return it.idss6; })?'SS6':'BARU';
}
function rkbChip(st){ return '<span class="bq '+(st==='CLOSE'?'ok':st==='OUTSTANDING'||st==='MENUNGGU APPROVAL'?'warn':st==='SS6'?'':'bad')+'">'+st+'</span>'; }
function rkbSave(list,msg){ return run('apiRkbSave',S.token,{list:list}).then(function(v){
  F.rkb=v; toast(msg||'RKB tersimpan'); if(S.page==='fu-rkb') pgRkb(); }); }
function rkbDurasi(x){
  var end=(rkbStatus(x)==='CLOSE'&&x.tglDatang)?x.tglDatang:fuToday();
  var d=Math.max(0,Math.round((new Date(end)-new Date(x.tgl))/864e5));
  return d===0?'Hari ini':d+' hari';
}
function pgRkb(){
  var el=$('#page'); if(!el) return;
  var m=F.rkbM||fuMonth(), q=(F.rkbQ||'').toLowerCase(), st=F.rkbSt||'';
  el.innerHTML='<div class="page-h"><h2>RKB FUEL</h2><div class="tools">'+
    '<input type="month" id="rkbM" value="'+m+'">'+
    '<input id="rkbQ" placeholder="Cari barang / pengaju / No RKB" value="'+esc(F.rkbQ||'')+'" style="min-width:230px">'+
    '<select id="rkbSt"><option value="">Semua status</option>'+
    ['MENUNGGU APPROVAL','BARU','SS6','OUTSTANDING','CLOSE'].map(function(x){return '<option'+(st===x?' selected':'')+'>'+x+'</option>';}).join('')+'</select>'+
    '<button class="btn" id="rkbNew">+ RKB baru</button></div></div><div id="rkbBody"><div class="empty">Memuat…</div></div>';
  $('#rkbM').onchange=function(){ F.rkbM=this.value; pgRkb(); };
  $('#rkbQ').oninput=function(){ F.rkbQ=this.value; pgRkb(); var i=$('#rkbQ'); i.focus(); i.setSelectionRange(i.value.length,i.value.length); };
  $('#rkbSt').onchange=function(){ F.rkbSt=this.value; pgRkb(); };
  $('#rkbNew').onclick=function(){ rkbForm(null); };
  runC('apiRkb',S.token).then(function(list){
    F.rkb=list||[];
    var rows=F.rkb.filter(function(x){ return (x.tgl||'').slice(0,7)===m; })
      .filter(function(x){ return !st||rkbStatus(x)===st; })
      .filter(function(x){ if(!q) return true;
        return (rkbNo(x)+' '+x.pengaju+' '+x.items.map(function(it){return it.barang;}).join(' ')).toLowerCase().indexOf(q)>=0; })
      .sort(function(a,b){ return a.tgl<b.tgl?1:a.tgl>b.tgl?-1:(+b.no)-(+a.no); });
    var all=F.rkb.filter(function(x){return (x.tgl||'').slice(0,7)===m;});
    var cnt=function(s){ return all.filter(function(x){return rkbStatus(x)===s;}).length; };
    var body=$('#rkbBody'); if(!body) return;
    body.innerHTML='<div class="kpis k4">'+
      kpiU('Pengajuan '+monthName(m),String(all.length),'RKB',all.reduce(function(a,x){return a+x.items.length;},0)+' barang')+
      kpiU('Belum ID SS6',String(cnt('BARU')),'RKB','')+
      kpiU('Outstanding',String(cnt('OUTSTANDING')),'RKB','barang belum lengkap',cnt('OUTSTANDING')?'warn':'')+
      kpiU('Close',String(cnt('CLOSE')),'RKB','',cnt('CLOSE')?'ok':'')+'</div>'+
      '<div class="card tc"><div class="tbl-wrap"><table class="dense"><thead><tr>'+
      '<th>Durasi</th><th>Status</th><th>Tanggal</th><th>Pemohon</th><th>No. RKB</th><th class="r">Total Item</th>'+
      '</tr></thead><tbody>'+
      (rows.length?rows.map(function(x){
        return '<tr data-rkb-row="'+x.id+'" style="cursor:pointer"><td class="nowrap">'+rkbDurasi(x)+'</td>'+
          '<td>'+rkbChip(rkbStatus(x))+'</td><td class="nowrap">'+fdate(x.tgl)+'</td>'+
          '<td>'+esc(x.pengaju||'-')+'</td><td class="nowrap"><b>'+esc(rkbNo(x))+'</b></td>'+
          '<td class="r num">'+x.items.length+'</td></tr>';
      }).join(''):'<tr><td class="empty" colspan="6">Tidak ada RKB pada filter ini</td></tr>')+
      '</tbody></table></div></div>';
    body.querySelectorAll('[data-rkb-row]').forEach(function(r){ r.onclick=function(){
      rkbDetail(F.rkb.filter(function(x){return x.id===r.dataset.rkbRow;})[0]); }; });
  }).catch(fail);
}

function rkbLockBtn(lab){ return '<button class="btn ghost" disabled title="Terkunci sampai GL approve"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" style="vertical-align:-2px;margin-right:6px"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>'+lab+'</button>'; }
function rkbHistHtml(x){
  if(!x.hist||!x.hist.length) return '';
  var rows=x.hist.slice().reverse().map(function(h){ var d=new Date(h.t);
    return '<tr><td class="nowrap">'+d.toLocaleDateString('id-ID',{day:'2-digit',month:'short',year:'numeric'})+' '+p2(d.getHours())+'.'+p2(d.getMinutes())+'</td><td>'+esc(h.aksi)+'</td><td>'+esc(h.oleh||'-')+'</td><td>'+esc(h.ke||'-')+'</td></tr>'; }).join('');
  return '<div style="margin-top:16px"><b>Riwayat</b><div class="tbl-wrap" style="margin-top:8px"><table class="dense"><thead><tr><th>Waktu</th><th>Aksi</th><th>Oleh</th><th>Ke</th></tr></thead><tbody>'+rows+'</tbody></table></div></div>';
}
function recvApprovalDetail(r){
  if(!r) return; var c=recvCalc(r), qf=r.QTY_FLOW!==''&&r.QTY_FLOW!=null?r.QTY_FLOW:c.qty;
  var kv=[['Tanggal',fdate(r.TANGGAL)+' · Shift '+esc(r.SHIFT)],['Transportir',esc(r.TRANSPORTIR||'-')],['No. BA / dokumen',esc(r.NO_DOKUMEN||'-')],['No PO',esc(r.NO_PO||'-')],
    ['Jalur → tandon',esc(r.JALUR||'-')+' → '+esc(r.STORAGE||'-')],['Qty flow',fn0(qf)+' L'],
    ['Dev. actual (tera − flow)',(r.DEV_ACT!==''&&r.DEV_ACT!=null?dev(Math.round(r.DEV_ACT))+' L':'-')],['Dev. DO (flow − DO)',(r.DEV_DO!==''&&r.DEV_DO!=null?dev(r.DEV_DO)+' L':'-')],
    ['Tera vs DO (tera − DO)',(r.DEV_TERA_DO!==''&&r.DEV_TERA_DO!=null?dev(Math.round(r.DEV_TERA_DO))+' L':'-')],
    ['Catatan approval',esc(r.CATATAN_APPROVAL||'-')],['Input oleh',esc(r.CREATED_BY||'-')]];
  modal('Approval Dokumen · Deviasi Penerimaan '+esc(r.NO_DOKUMEN||''),
    '<table class="kv-t">'+kv.map(function(x){return '<tr><td>'+x[0]+'</td><td>'+x[1]+'</td></tr>';}).join('')+'</table>',
    (isApprovalUser()?'<button class="btn ghost" data-close>Tutup</button><button class="btn ghost" id="rvApReject">Tolak</button><span class="sp"></span><button class="btn" id="rvApOk">Approve</button>':'<button class="btn ghost" data-close>Tutup</button>'));
  var act=function(aksi){ run('apiRecvApprovalSave',S.token,r.ID,aksi).then(function(){
      closeModal(); toast(aksi==='APPROVE'?'Penerimaan di-approve':'Penerimaan ditolak'); pgApprovalDokumen(); }).catch(fail); };
  if($('#rvApOk')) $('#rvApOk').onclick=function(){ act('APPROVE'); };
  if($('#rvApReject')) $('#rvApReject').onclick=function(){ confirmBox('Tolak penerimaan','Tolak approval deviasi '+esc(r.NO_DOKUMEN||'')+'?',function(){ act('REJECT'); }); };
}
/* Approval Dokumen: satu menu monitoring approval GL terpilih — Rekapan Transfer, RKB,
   Kelengkapan FT, dan deviasi penerimaan. Form Refueling tidak pakai approval GL:
   DONE CHECK Admin Fuel adalah tahap terakhir, jadi tidak masuk menu ini. */
/* Baris yang memenuhi filter Search aktif di tabel Approval Dokumen.
   Pagination Show tidak membatasi: semua hasil Search ikut, bukan cuma halaman tampil. */
function apDokRowsTerfilter(){
  var rows=F.apDokRows||[];
  var inp=document.querySelector('#apDokBody .fc-dshow-search input');
  var needle=inp?inp.value.trim().toLowerCase().replace(/\s+/g,' '):'';
  if(!needle) return rows.slice();
  var trs=document.querySelectorAll('#apDokBody tr[data-ap-dok]');
  if(!trs.length) return rows.filter(function(r){
    return (r.jenis+' '+r.tgl+' '+r.no+' '+r.dari+' '+r.gl+' '+r.ket+' '+r.status).toLowerCase().indexOf(needle)>=0; });
  var out=[];
  trs.forEach(function(tr){
    if(tr.textContent.toLowerCase().replace(/\s+/g,' ').indexOf(needle)>=0) out.push(rows[+tr.dataset.apDok]);
  });
  return out.filter(Boolean);
}
/* Approve Semua: hanya dokumen yang akun login boleh approve satu-satu.
   Deviasi Penerimaan: ADMIN/SCM semua (termasuk GL kosong), GL hanya yang
   ditujukan ke dia (daftar dari backend sudah tersaring begitu).
   Rekapan Transfer: GL terpilih + DONE CHECK. RKB dan Kelengkapan FT wajib
   buka detail dulu, jadi dilewati dan dilaporkan, tidak dipaksa approve. */
function apDokApproveSemua(){
  if(!isApprovalUser()){ toast('Approve hanya Admin/SCM/GL'); return; }
  var btn=$('#apDokAll');
  if(btn&&btn.disabled) return;
  var rows=apDokRowsTerfilter(), eligible=[], dilewati=[];
  rows.forEach(function(r){
    if(r.jenis==='Deviasi Penerimaan'&&r.id) eligible.push(r);
    else if(r.jenis==='Rekapan Transfer'&&r.approve) eligible.push(r);
    else if(r.jenis==='RKB') dilewati.push({no:r.no,jenis:r.jenis,m:'Wajib buka detail RKB dulu (cek barang/qty)'});
    else if(r.jenis==='Kelengkapan FT') dilewati.push({no:r.no,jenis:r.jenis,m:r.status==='MENUNGGU CHECK'?'Menunggu DONE CHECK Admin dulu':'Wajib buka detail Kelengkapan FT dulu'});
    else if(r.jenis==='Rekapan Transfer') dilewati.push({no:r.no,jenis:r.jenis,m:r.status==='MENUNGGU CHECK'?'Menunggu DONE CHECK Admin dulu':'Approve hanya GL terpilih ('+(r.gl||'-')+')'});
    else dilewati.push({no:r.no,jenis:r.jenis,m:'Tidak eligible untuk akun ini'});
  });
  var perJenis=function(list){ var c={}; list.forEach(function(r){ c[r.jenis]=(c[r.jenis]||0)+1; });
    return Object.keys(c).map(function(k){ return k+' '+c[k]; }).join(', '); };
  if(!eligible.length){
    if(dilewati.length) apDokHasil(0,dilewati,[]);
    else toast('Tidak ada dokumen siap approve');
    return;
  }
  confirmBox('Approve Semua','Approve '+eligible.length+' dokumen sekaligus? Rincian: '+perJenis(eligible)+'.'+
    (dilewati.length?' '+dilewati.length+' dokumen dilewati ('+perJenis(dilewati)+'), alasannya dilaporkan sesudah proses.':'')+
    ' Batal tidak mengubah apa pun.',function(){
    var b=$('#apDokAll');
    if(b){ b.disabled=true; b.textContent='Memproses…'; }
    var ok=0,gagal=[],chain=Promise.resolve();
    var devs=eligible.filter(function(r){ return r.jenis==='Deviasi Penerimaan'; });
    var trfs=eligible.filter(function(r){ return r.jenis==='Rekapan Transfer'; });
    if(devs.length) chain=chain.then(function(){
      return run('apiRecvApprovalSemua',S.token,devs.map(function(r){ return r.id; })).then(function(v){
        ok+=(v.ok||[]).length;
        (v.dilewati||[]).forEach(function(x){ dilewati.push({no:x.no||'-',jenis:'Deviasi Penerimaan',m:x.alasan||'Dilewati'}); });
      }).catch(function(e){ devs.forEach(function(r){ gagal.push({no:r.no,jenis:r.jenis,m:(e&&e.message)||String(e||'Gagal')}); }); });
    });
    trfs.forEach(function(r){ chain=chain.then(function(){
      return r.approve().then(function(){ ok++; })
        .catch(function(e){ gagal.push({no:r.no,jenis:r.jenis,m:(e&&e.message)||String(e||'Gagal')}); }); }); });
    chain.then(function(){
      toast('Approve Semua selesai: '+ok+' berhasil'+(dilewati.length?', '+dilewati.length+' dilewati':'')+(gagal.length?', '+gagal.length+' gagal':''));
      pgApprovalDokumen();
      if(dilewati.length||gagal.length) apDokHasil(ok,dilewati,gagal);
    });
  });
}
/* hasil akhir per dokumen: berhasil dihitung, dilewati dan gagal ditulis alasannya */
function apDokHasil(ok,dilewati,gagal){
  var baris=function(list,lab){ return list.map(function(a){
    return '<tr><td>'+esc(lab)+'</td><td>'+esc(a.jenis||'-')+'</td><td class="nowrap mono"><b>'+esc(a.no||'-')+'</b></td><td>'+esc(a.m)+'</td></tr>'; }).join(''); };
  modal('Approve Semua: '+ok+' berhasil, '+dilewati.length+' dilewati, '+gagal.length+' gagal',
    '<p>'+ok+' berhasil, '+dilewati.length+' dilewati, '+gagal.length+' gagal.</p>'+
    '<div class="tbl-wrap"><table class="dense no-filter"><thead><tr><th>Hasil</th><th>Dokumen</th><th>Nomor</th><th>Alasan</th></tr></thead><tbody>'+
    baris(dilewati,'Dilewati')+baris(gagal,'Gagal')+'</tbody></table></div>',
    '<span class="sp"></span><button class="btn" data-close>Tutup</button>');
}
/* tombol di tiap baris (GL saja): dokumen yang siap diputuskan langsung Approve/Tolak, sisanya Buka detail */
function apDokAksiHtml(r,i){
  return '<td class="nowrap">'+(r.approve?'<button type="button" class="btn sm" data-ap-ok="'+i+'">Approve</button>':'')+
    (r.tolak?' <button type="button" class="btn ghost sm" data-ap-no="'+i+'">Tolak</button>':'')+
    (!r.approve?'<button type="button" class="btn ghost sm" data-ap-buka="'+i+'">Buka</button>':'')+'</td>';
}
function apDokAksi(r,tolak){
  confirmBox((tolak?'Tolak ':'Approve ')+r.jenis,(tolak?'Tolak ':'Approve ')+r.jenis+' '+r.no+' ('+r.ket+')?'+(r.info?' '+r.info:''),function(){
    (tolak?r.tolak:r.approve)().then(function(){ toast(r.no+(tolak?' ditolak':' di-approve')); if(S.page==='fu-rkb-approval') pgApprovalDokumen(); }).catch(fail); });
}
function apDokDownloadReport(){
  var rows=F.apDokRows||[];
  var csv='Dokumen,Tanggal,Nomor,Dari,GL,Keterangan,Status\n'+rows.map(function(r){
    return [r.jenis,r.tgl,r.no,r.dari,r.gl||'',r.ket,r.status].map(function(v){ return '"'+String(v==null?'':v).replace(/"/g,'""')+'"'; }).join(',');
  }).join('\n');
  var a=document.createElement('a'); a.href=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));
  a.download='Report-Approval-Dokumen.csv'; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function(){ URL.revokeObjectURL(a.href); },1000);
}
/* Approval Dokumen di bawah RKB, sama untuk admin dan GL:
   GL = dokumen ditujukan ke dia + Approve Semua. Admin/SCM = semua dokumen + download report
   + Approve Semua khusus dokumen yang boleh dia approve satu-satu (Deviasi Penerimaan,
   termasuk yang GL-nya kosong); dokumen lain tetap GL terpilih / wajib buka detail. */
function pgApprovalDokumen(){
  var el=$('#page'); if(!el) return;
  var admin=isApprovalAdmin();
  el.innerHTML='<div class="page-h"><h2>Approval Dokumen</h2><div class="tools">'+
    (admin?'<button class="btn ghost" id="apDokReport">Download Report</button> ':'')+
    '<button class="btn" id="apDokAll">Approve Semua</button>'+
    '</div></div><div id="apDokBody"><div class="empty">Memuat…</div></div>';
  if($('#apDokAll')) $('#apDokAll').onclick=apDokApproveSemua;
  if($('#apDokReport')) $('#apDokReport').onclick=apDokDownloadReport;
  var kosong=function(){ return []; };
  Promise.all([runC('apiRekapanForms',S.token).catch(kosong),runC('apiRkb',S.token).catch(kosong),runC('apiRecvApprovalList',S.token).catch(kosong),kelApi('/api/kelengkapan/forms').then(function(j){return j.forms||[];}).catch(kosong)])
  .then(function(x){
    var body=$('#apDokBody'); if(!body||S.page!=='fu-rkb-approval') return;
    F.rekForms=x[0]||[]; F.rkb=x[1]||[]; F.recvApRows=x[2]||[];
    var rows=[];
    F.rekForms.filter(function(f){ return isTrfRekF(f)&&f.status!=='APPROVE'&&(admin||rkbMine(f)); }).forEach(function(f){
      rows.push({id:f.id,jenis:'Rekapan Transfer',tgl:String(f.tanggal).slice(0,10),no:f.nomor,dari:f.created_by||'-',gl:f.gl||'-',
        ket:'Transfer Stock · Shift '+f.shift,status:f.status_tampil||f.status,chip:rekChip(f.status_tampil||f.status),
        approve:!admin&&f.status==='DONE CHECK'&&rkbMine(f)?function(){ return run('apiRekapanApprove',S.token,f.id); }:null,
        buka:function(){ trfRekapDetail(f); }}); });
    F.rkb.filter(function(r){ return rkbPending(r)&&(admin||rkbMine(r)); }).forEach(function(r){
      rows.push({jenis:'RKB',tgl:r.tgl,no:rkbNo(r),dari:r.pengaju||'-',gl:r.gl||'-',ket:r.items.length+' barang',
        status:'MENUNGGU APPROVAL',chip:rkbChip('MENUNGGU APPROVAL'),buka:function(){ rkbApprovalDetail(r); }}); });
    F.recvApRows.forEach(function(r){
      rows.push({id:r.ID,jenis:'Deviasi Penerimaan',tgl:r.TANGGAL,no:r.NO_DOKUMEN||'-',dari:r.CREATED_BY||'-',gl:r.APPROVAL_GL||'-',
        ket:(r.JALUR||'-')+' → '+(r.STORAGE||'-'),status:'MENUNGGU',chip:'<span class="bq warn">MENUNGGU</span>',
        info:'Dev. actual '+(r.DEV_ACT!==''&&r.DEV_ACT!=null?n0(r.DEV_ACT)+' L':'-')+', Dev. DO '+(r.DEV_DO!==''&&r.DEV_DO!=null?n0(r.DEV_DO)+' L':'-')+'.',
        approve:function(){ return run('apiRecvApprovalSave',S.token,r.ID,'APPROVE'); },
        tolak:function(){ return run('apiRecvApprovalSave',S.token,r.ID,'REJECT'); },
        buka:function(){ recvApprovalDetail(r); }}); });
    (x[3]||[]).filter(function(f){ return f.jenis!=='INSPEKSI'&&f.status!=='APPROVE'&&(admin||rkbMine(f)); }).forEach(function(f){
      rows.push({jenis:'Kelengkapan FT',tgl:String(f.tanggal).slice(0,10),no:f.nomor,dari:f.created_by||'-',gl:f.gl||'-',
        ket:'FT '+f.ft+' · '+kelJenisLb(f.jenis)+((f.selisih||[]).length?' · beda '+f.selisih.length+' item':''),
        status:f.status,chip:kelChip(f),buka:function(){ KEL.forms=x[3]||[]; kelDetail(f); }}); });
    rows.sort(function(a,b){ return String(a.tgl).localeCompare(String(b.tgl))||String(a.jenis).localeCompare(String(b.jenis)); });
    F.apDokRows=rows;
    var cnt=function(j){ return rows.filter(function(r){ return r.jenis===j&&r.status!=='APPROVE'; }).length; };
    body.innerHTML='<div class="kpis k4">'+kpiU('RKB',String(cnt('RKB')),'menunggu','')+kpiU('Deviasi Penerimaan',String(cnt('Deviasi Penerimaan')),'menunggu','')+kpiU('Rekapan Transfer',String(cnt('Rekapan Transfer')),'menunggu','')+kpiU('Kelengkapan FT',String(cnt('Kelengkapan FT')),'menunggu','')+'</div>'+
      '<div class="card tc">'+tcHead('Approval Dokumen','','','apDokN')+'<div class="tbl-wrap"><table class="dense"><thead><tr><th>Dokumen</th><th>Tanggal</th><th>Nomor</th><th>Dari</th><th>GL</th><th>Keterangan</th><th>Status</th>'+'<th>Aksi</th>'+'</tr></thead><tbody>'+
      (rows.length?rows.map(function(r,i){ return '<tr data-ap-dok="'+i+'" style="cursor:pointer"><td><b>'+esc(r.jenis)+'</b></td><td class="nowrap">'+fdate(r.tgl)+'</td><td class="nowrap mono"><b>'+esc(r.no)+'</b></td><td>'+esc(r.dari)+'</td><td>'+esc(r.gl)+'</td><td>'+esc(r.ket)+'</td><td>'+r.chip+'</td>' +apDokAksiHtml(r,i)+'</tr>'; }).join('')
      :'<tr><td class="empty" colspan="8">Tidak ada dokumen menunggu approval</td></tr>')+'</tbody></table></div></div>';
    var n=$('#apDokN'); if(n) n.textContent=rows.length+' dokumen';
    body.querySelectorAll('[data-ap-dok]').forEach(function(tr){ tr.onclick=function(ev){
      var b=ev.target.closest('button'), r=F.apDokRows[+tr.dataset.apDok];
      if(b&&b.dataset.apOk!=null) return apDokAksi(r,false);
      if(b&&b.dataset.apNo!=null) return apDokAksi(r,true);
      r.buka(); }; });
  }).catch(fail);
}
/* Arsip BA: di bawah Approval Dokumen (Perencanaan & Dokumen).
   Hanya dokumen selesai (FULL APPROVE; Form Refueling cukup DONE CHECK Admin
   Fuel, tanpa approval GL); yang masih menunggu tetap di Approval Dokumen,
   jadi satu dokumen tidak dobel di dua menu. Data terkunci: Lihat hanya
   membaca, tidak ada Edit/Hapus/Approve di sini. Print PDF dari Arsip,
   header/footer + QR tanda tangan tiap lembar (fungsi print BA yang sama). */
/* Hidden reversible (Ocep 2027-01-02, dipasang lagi): Arsip BA hanya tampil/dihitung mulai
   2 Januari 2027. Dokumen sebelum itu tetap tersimpan di sumbernya masing-masing
   (tidak dihapus, penomoran BA tetap dari ba_documents); untuk memunculkan lagi
   hapus filter ARSIP_MULAI di pgArsipBa. Approval Dokumen tidak ikut terpengaruh. */
var ARSIP_MULAI='2027-01-02';
var ARSIP_TABS=[['','Semua'],['REFUELING','Refueling'],['PENERIMAAN','Penerimaan'],['TRANSFER','Transfer'],['LIMBAH','Limbah'],['RKB','RKB'],['LAIN','BA lain']];
function arsipKv(rows){
  return '<table class="kv-t">'+rows.map(function(x){ return '<tr><td>'+x[0]+'</td><td>'+x[1]+'</td></tr>'; }).join('')+'</table>';
}
function arsipRecvLihat(r){
  var kv=[['Nomor dokumen',esc(r.NO_DOKUMEN||'-')],['Tanggal',fdate(r.TANGGAL)+' · Shift '+esc(r.SHIFT)],
    ['Transportir',esc(r.TRANSPORTIR||'-')],['Driver',esc(r.DRIVER||'-')],
    ['No polisi / lambung',esc(r.NOPOL||'-')+' / '+esc(r.NO_LAMBUNG||'-')],['No PO',esc(r.NO_PO||'-')],
    ['Jalur → tandon',esc(r.JALUR||'-')+' → '+esc(r.STORAGE||'-')],
    ['Qty diterima (flowmeter)',(r.QTY_FLOW===''||r.QTY_FLOW==null?'-':n0(r.QTY_FLOW)+' L')],
    ['Status','<span class="bq ok">APPROVE</span>'],['GL Fuel',esc(r.APPROVAL_GL||'-')],
    ['Dibuat oleh',esc(r.CREATED_BY||'-')],['Keterangan',esc(r.KETERANGAN||'-')]];
  modal('Arsip BA · Penerimaan '+esc(r.NO_DOKUMEN||''),arsipKv(kv),
    '<button class="btn ghost" data-close>Tutup</button><span class="sp"></span><button class="btn" id="arsPrint">Print PDF</button>');
  $('#arsPrint').onclick=function(){ recvBukti(r); };
}
function arsipLimbahLihat(r){
  var kv=[['Nomor BA',esc(r.NO_DOKUMEN||'-')],['Tanggal',fdate(r.TANGGAL)+' · Shift '+esc(r.SHIFT)],
    ['Jenis','Pembuangan Limbah Biosolar'],['Dari',esc(r.DARI||'-')],
    ['Qty',n0(Number(r.QTY)||0)+' L'],['Status','<span class="bq ok">APPROVE</span>'],
    ['GL Fuel',esc(r.REV_GL||'-')],['Dibuat oleh',esc(r.CREATED_BY||'-')],
    ['Alasan',esc(r.ALASAN||'-')],['Keterangan',esc(r.KETERANGAN||'-')],['Foto',r.FOTO_ADA?'Ada':'-']];
  modal('Arsip BA · Limbah '+esc(r.NO_DOKUMEN||''),arsipKv(kv),
    '<button class="btn ghost" data-close>Tutup</button><span class="sp"></span><button class="btn" id="arsPrint">Print PDF</button>');
  $('#arsPrint').onclick=function(){ nonpoLimbahPrint(r); };
}
function arsipRkbLihat(x){
  var rows=x.items.map(function(it,i){
    return '<tr><td class="c">'+(i+1)+'</td><td><b>'+esc(it.barang)+'</b>'+(it.ukuran?' <span style="color:var(--muted)">'+esc(it.ukuran)+'</span>':'')+
      (it.ket?'<div style="color:var(--muted);font-size:13px">'+esc(it.ket)+'</div>':'')+'</td>'+
      '<td class="r num">'+n0(it.qty)+' '+esc(it.satuan)+'</td></tr>'; }).join('');
  modal('Arsip BA · RKB '+rkbNo(x),
    '<div style="color:var(--muted);margin-bottom:12px">'+fdate(x.tgl)+' · Pengaju '+esc(x.pengaju||'-')+
    ' · GL '+esc(x.approvedBy||x.gl||'-')+' · <span class="bq ok">APPROVE</span> · data terkunci</div>'+
    '<div class="tbl-wrap"><table class="dense"><thead><tr><th>No</th><th>Barang</th><th class="r">Qty disetujui</th></tr></thead><tbody>'+rows+'</tbody></table></div><div id="arsQr"></div>',
    '<button class="btn ghost" data-close>Tutup</button><span class="sp"></span><button class="btn" id="arsPrint">Print PDF</button>');
  var md=$('#modalRoot .modal'); if(md) md.classList.add('m-lg');
  $('#arsPrint').onclick=function(){ rkbPrint(x); };
  rkbQrs(x,76).then(function(q){ var el=$('#arsQr'); if(el) el.innerHTML=ttdRowHtml(q.list,q.qr); }).catch(function(){});
}
function arsipNonpoLihat(r){
  var kv=[['Nomor BA',esc(r.NO_DOKUMEN||'-')],['Tanggal',fdate(r.TANGGAL)+' · Shift '+esc(r.SHIFT)],
    ['Jenis','Non-PO '+esc(r.JENIS||'-')],['Dari',esc(r.DARI||'-')],['Ke',esc(r.KE||'-')],
    ['Qty',n0(Number(r.QTY)||0)+' L'],['Status','<span class="bq ok">APPROVE</span>'],
    ['GL Fuel',esc(r.REV_GL||'-')],['Dibuat oleh',esc(r.CREATED_BY||'-')],
    ['Alasan',esc(r.ALASAN||'-')],['Keterangan',esc(r.KETERANGAN||'-')]];
  modal('Arsip BA · Non-PO '+esc(r.JENIS||'')+' '+esc(r.NO_DOKUMEN||''),arsipKv(kv),
    '<button class="btn ghost" data-close>Tutup</button><span class="sp"></span><button class="btn" id="arsPrint">Print PDF</button>');
  $('#arsPrint').onclick=function(){ arsipNonpoPrint(r); };
}
function arsipNonpoPrint(r){ var bw=baWordingCustom('nonpo',{});
  var w=window.open('','_blank'); if(!w){ toast('Pop-up diblokir browser'); return; }
  var rows=[['Nomor BA',r.NO_DOKUMEN||'-'],['Tanggal',fdate(r.TANGGAL)+' · Shift '+(r.SHIFT||'-')],
    ['Jenis','Non-PO '+(r.JENIS||'-')],['Dari',r.DARI||'-'],['Ke',r.KE||'-'],
    ['Qty',n0(Number(r.QTY)||0)+' L'],['Alasan',r.ALASAN||'-'],['Keterangan',r.KETERANGAN||'-']]
    .map(function(x){ return '<tr><td style="padding:3px 4px;border:1px solid #999;width:32%">'+esc(x[0])+'</td><td style="padding:3px 4px;border:1px solid #999">'+esc(x[1])+'</td></tr>'; }).join('');
  var sig='<table style="width:100%;margin-top:36px;text-align:center"><tr><td>Dibuat oleh<br><br><br><b>'+esc(r.CREATED_BY||'-')+'</b>'+(bw&&bw.job(0,'')?'<br>'+esc(bw.job(0,'')):'')+'</td>'+
    '<td>Diketahui GL Fuel<br><br><br><b>'+esc(r.REV_GL||'-')+'</b>'+(bw&&bw.job(1,'')?'<br>'+esc(bw.job(1,'')):'')+'</td></tr></table>';
  var html=baDoc('BA Non-PO '+esc(r.NO_DOKUMEN||''),baPaginate([
    {h:30,html:'<div style="text-align:center;font-weight:800;font-size:16px;margin-bottom:14px">'+esc(bw&&bw.judul?bw.judul:'BERITA ACARA NON-PO '+(r.JENIS||''))+'</div>'+(bw&&bw.perihal?'<p style="text-align:center;font-weight:bold">Perihal: '+esc(bw.perihal)+'</p>':'')+(bw&&bw.intro?'<p>'+esc(bw.intro)+'</p>':'')},
    {h:90,html:'<table style="width:100%;border-collapse:collapse;font-size:12px">'+rows+'</table>'},
    {h:60,html:(bw&&bw.penutup?'<p>'+esc(bw.penutup)+'</p>':'')+sig}]));
  w.document.write(html); w.document.close(); baPrintWin(w);
}
function arsipBaDocLihat(doc){
  var kv=[['Nomor BA',esc(doc.nomor||'-')],['Jenis',esc(doc.key||'-')+' · '+esc(doc.mode||'-')],
    ['Periode',fdate(doc.from)+' – '+fdate(doc.to)],['Status','<span class="bq ok">APPROVE</span>'],
    ['Dibuat oleh',esc(doc.createdBy||'-')],['Revisi',doc.rev?'REV-'+doc.rev:'ASLI']];
  modal('Arsip BA · '+esc(doc.nomor||''),arsipKv(kv),
    '<button class="btn ghost" data-close>Tutup</button><span class="sp"></span><button class="btn" id="arsPrint">Print PDF</button>');
  $('#arsPrint').onclick=function(){ bauPrint(doc); };
}
function arsipBastLihat(x){
  var kv=[['No. PO',esc(x.noPo||'-')],['Periode',fdate(x.dari)+' – '+fdate(x.sampai)],
    ['Kapal',esc(x.kapal||'-')],['Status','<span class="bq ok">SELESAI · TTD</span>'],
    ['Dibuat oleh',esc(x.buat||'-')],['GL Fuel',esc(x.gl||'-')],['Supplier',esc(x.supplier||'-')]];
  modal('Arsip BA · BAST PO Kapal '+esc(x.noPo||''),arsipKv(kv),
    '<button class="btn ghost" data-close>Tutup</button><span class="sp"></span><button class="btn ghost" id="arsFile">Lihat file TTD</button><button class="btn" id="arsPrint">Print PDF</button>');
  $('#arsPrint').onclick=function(){ bastPrint(x); };
  $('#arsFile').onclick=function(){ bastOpenFeedback(x); };
}
function pgArsipBa(){
  var el=$('#page'); if(!el) return;
  var st=F.arsip||(F.arsip={tab:'',q:'',dari:'',sampai:'',shift:'',rows:null});
  el.innerHTML='<div class="page-h"><div><h2>Arsip BA</h2></div><div class="tools">'+baWordingBtn('stock-opname')+'</div></div>'+
    '<div id="arsBody"><div class="empty">Memuat arsip…</div></div>';
  var kosong=function(){ return []; };
  var a0='2020-01-01', b0='2099-12-31';
  Promise.all([
    runC('apiRekapanForms',S.token).catch(kosong),
    runC('apiRkb',S.token).catch(kosong),
    runC('apiFuelList',S.token,'PENERIMAAN',a0,b0).catch(kosong),
    runC('apiFuelList',S.token,'NONPO',a0,b0).catch(kosong),
    kelApi('/api/kelengkapan/forms').then(function(j){ return j.forms||[]; }).catch(kosong),
    runC('apiBaDocs',S.token,'*').catch(kosong),
    runC('apiBast',S.token).catch(kosong)
  ]).then(function(x){
    if(S.page!=='fu-arsip-ba') return;
    F.rekForms=x[0]||[]; F.rkb=x[1]||[];
    var rows=[], seen={};
    var push=function(r){ if(seen[r.key]) return; seen[r.key]=1; rows.push(r); };
    F.rekForms.filter(function(f){ return f.status==='APPROVE'||(!isTrfRekF(f)&&f.status==='DONE CHECK'); }).forEach(function(f){
      var trf=isTrfRekF(f);
      push({key:(trf?'TRANSFER':'REFUELING')+'|'+f.id,tab:trf?'TRANSFER':'REFUELING',
        jenis:trf?'Transfer':'Refueling',tgl:String(f.tanggal).slice(0,10),shift:String(f.shift),
        no:f.nomor,dari:f.created_by||'-',gl:trf?(f.approved_by||f.gl||'-'):'-',status:f.status,
        ket:trf?'Transfer Stock':'FT '+f.ft,
        lihat:function(){ if(trf) trfRekapDetail(f); else rekapanDetail(f); },
        print:function(){ if(trf) trfRekapPrint(f); else rekapanPrint(f); }});
    });
    (x[2]||[]).filter(function(r){ return r.APPROVAL_STATUS==='APPROVED'||(!r.APPROVAL_STATUS&&!(r.ANALISA&&r.ANALISA.merah)); }).forEach(function(r){
      push({key:'PENERIMAAN|'+r.ID,tab:'PENERIMAAN',jenis:'Penerimaan',tgl:String(r.TANGGAL).slice(0,10),
        shift:String(r.SHIFT),no:r.NO_DOKUMEN||'-',dari:r.CREATED_BY||'-',gl:r.APPROVAL_GL||'-',
        ket:(r.TRANSPORTIR||'-')+' · '+(r.JALUR||'-')+' → '+(r.STORAGE||'-'),
        lihat:function(){ arsipRecvLihat(r); },print:function(){ recvBukti(r); }});
    });
    (x[3]||[]).filter(function(r){ return !!r.REV_GL; }).forEach(function(r){
      var limb=r.JENIS==='LIMBAH';
      push({key:'NONPO|'+r.ID,tab:limb?'LIMBAH':'LAIN',jenis:limb?'Limbah':'Non-PO '+r.JENIS,tgl:String(r.TANGGAL).slice(0,10),
        shift:String(r.SHIFT),no:r.NO_DOKUMEN||'-',dari:r.CREATED_BY||'-',gl:r.REV_GL||'-',
        ket:'Dari '+(r.DARI||'-')+' · '+n0(Number(r.QTY)||0)+' L',
        lihat:function(){ if(limb) arsipLimbahLihat(r); else arsipNonpoLihat(r); },
        print:function(){ if(limb) nonpoLimbahPrint(r); else arsipNonpoPrint(r); }});
    });
    F.rkb.filter(function(r){ return r.approval==='APPROVED'; }).forEach(function(r){
      push({key:'RKB|'+r.id,tab:'RKB',jenis:'RKB',tgl:String(r.tgl).slice(0,10),shift:'-',
        no:rkbNo(r),dari:r.pengaju||'-',gl:r.approvedBy||r.gl||'-',ket:r.items.length+' barang',
        lihat:function(){ arsipRkbLihat(r); },print:function(){ rkbPrint(r); }});
    });
    (x[4]||[]).filter(function(f){ return f.status==='APPROVE'||(f.jenis==='INSPEKSI'&&f.status==='TERCATAT'); }).forEach(function(f){
      push({key:'LAIN|'+f.id,tab:'LAIN',jenis:'BA lain · Kelengkapan FT',tgl:String(f.tanggal).slice(0,10),
        shift:'-',no:f.nomor,dari:f.created_by||'-',gl:f.approved_by||f.gl||'-',
        ket:'FT '+f.ft+' · '+kelJenisLb(f.jenis),
        lihat:function(){ KEL.forms=x[4]||[]; kelDetail(f); },
        print:function(){ KEL.forms=x[4]||[]; kelPrint(f); }});
    });
    (x[5]||[]).forEach(function(doc){
      var sg=(doc.sg&&doc.sg[1]&&doc.sg[1][0])||'-';
      push({key:'BADOC|'+doc.id,tab:'LAIN',jenis:'BA lain · '+(doc.key||doc.mode||'BA tersimpan'),
        tgl:String(doc.from||doc.createdAt||'').slice(0,10),shift:'-',no:doc.nomor,
        dari:doc.createdBy||'-',gl:sg,ket:(doc.mode||'')+' · '+fdate(doc.from)+' – '+fdate(doc.to),
        lihat:function(){ arsipBaDocLihat(doc); },print:function(){ bauPrint(doc); }});
    });
    (x[6]||[]).filter(function(b){ return !!b.feedback; }).forEach(function(b){
      push({key:'BAST|'+b.id,tab:'LAIN',jenis:'BAST PO Kapal',
        tgl:String(b.dibuat||b.dari||'').slice(0,10),shift:'-',no:'PO '+b.noPo,
        dari:b.buat||'-',gl:b.gl||'-',ket:(b.kapal||'-')+' · '+fdate(b.dari)+' – '+fdate(b.sampai)+' · file TTD ada',
        lihat:function(){ arsipBastLihat(b); },print:function(){ bastPrint(b); }});
    });
    rows=rows.filter(function(r){ return r.tgl>=ARSIP_MULAI; });
    rows.sort(function(p,q){ return String(q.tgl).localeCompare(String(p.tgl))||String(q.no).localeCompare(String(p.no)); });
    st.rows=rows;
    arsipDraw();
  }).catch(fail);
}
function arsipDraw(){
  var st=F.arsip, body=$('#arsBody'); if(!body||!st||!st.rows) return;
  var cnt=function(t){ return st.rows.filter(function(r){ return !t||r.tab===t; }).length; };
  var q=st.q.trim().toUpperCase();
  var view=st.rows.filter(function(r){
    if(st.tab&&r.tab!==st.tab) return false;
    if(q&&String(r.no).toUpperCase().indexOf(q)<0) return false;
    if(st.dari&&r.tgl<st.dari) return false;
    if(st.sampai&&r.tgl>st.sampai) return false;
    if(st.shift&&r.shift!==st.shift) return false;
    return true;
  });
  F.arsipView=view;
  var fld='display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--muted)';
  body.innerHTML=
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin-bottom:12px" id="arsCards">'+
    ARSIP_TABS.map(function(t){
      var on=st.tab===t[0];
      return '<button type="button" data-ars-card="'+t[0]+'" title="Filter '+t[1]+'" style="text-align:left;cursor:pointer;border:1px solid '+(on?'var(--navy)':'var(--line)')+';border-radius:12px;padding:12px;background:'+(on?'var(--navy)':'var(--card)')+';color:'+(on?'var(--on-strong)':'inherit')+'">'+
      '<div style="font-size:12px;opacity:.75">'+t[1]+'</div>'+
      '<div style="font-size:24px;font-weight:800;line-height:1.2">'+cnt(t[0])+'</div>'+
      '<div style="font-size:12px;opacity:.75">dokumen</div></button>';
    }).join('')+'</div>'+
    '<div class="card" style="padding:12px;margin-bottom:12px"><div style="display:flex;gap:12px;flex-wrap:wrap;align-items:end">'+
    '<label style="'+fld+'">Nomor<input id="arsQ" placeholder="Cari nomor dokumen" value="'+esc(st.q)+'" style="min-width:220px"></label>'+
    '<label style="'+fld+'">Jenis<select id="arsJenis">'+ARSIP_TABS.map(function(t){
      return '<option value="'+t[0]+'"'+(st.tab===t[0]?' selected':'')+'>'+t[1]+'</option>'; }).join('')+'</select></label>'+
    '<label style="'+fld+'">Tanggal dari<input type="date" id="arsDari" value="'+esc(st.dari)+'"></label>'+
    '<label style="'+fld+'">Sampai<input type="date" id="arsSampai" value="'+esc(st.sampai)+'"></label>'+
    '<label style="'+fld+'">Shift<select id="arsShift"><option value="">Semua</option>'+
    '<option value="1"'+(st.shift==='1'?' selected':'')+'>Shift 1</option>'+
    '<option value="2"'+(st.shift==='2'?' selected':'')+'>Shift 2</option></select></label>'+
    '<button type="button" class="btn ghost sm" id="arsReset">Reset</button></div></div>'+
    '<div class="card tc">'+tcHead('Arsip BA','','','arsN')+'<div class="tbl-wrap"><table class="dense"><thead><tr>'+
    '<th>Jenis</th><th>Tanggal</th><th>Shift</th><th>Nomor</th><th>Dari</th><th>GL</th><th>Keterangan</th><th>Status</th><th>Aksi</th>'+
    '</tr></thead><tbody>'+
    (view.length?view.map(function(r,i){
      return '<tr data-ars-row="'+i+'" title="Klik baris untuk tampilkan Lihat / Print PDF" style="cursor:pointer"><td><b>'+esc(r.jenis)+'</b></td><td class="nowrap">'+fdate(r.tgl)+'</td><td class="c">'+esc(r.shift)+'</td>'+
      '<td class="nowrap mono"><b>'+esc(r.no)+'</b></td><td>'+esc(r.dari)+'</td><td>'+esc(r.gl)+'</td><td>'+esc(r.ket)+'</td>'+
      '<td><span class="bq ok">'+esc(r.status||'APPROVE')+'</span></td>'+
      '<td class="nowrap"><span data-ars-aksi="'+i+'" hidden><button type="button" class="btn ghost sm" data-ars-lihat="'+i+'">Lihat</button> '+
      '<button type="button" class="btn sm" data-ars-print="'+i+'">Print PDF</button></span></td></tr>';
    }).join(''):'<tr><td class="empty" colspan="9">Tidak ada dokumen arsip yang cocok</td></tr>')+
    '</tbody></table></div></div>';
  var n=$('#arsN'); if(n) n.textContent=view.length+' dokumen';
  body.querySelectorAll('[data-ars-card]').forEach(function(b){ b.onclick=function(){ st.tab=b.dataset.arsCard; arsipDraw(); }; });
  body.querySelectorAll('[data-ars-row]').forEach(function(tr){ tr.onclick=function(e){
    if(e.target.closest('button')) return;
    var was=tr.classList.contains('ars-open');
    body.querySelectorAll('[data-ars-row]').forEach(function(x){ x.classList.remove('ars-open'); x.style.background=''; });
    body.querySelectorAll('[data-ars-aksi]').forEach(function(x){ x.hidden=true; });
    if(!was){ tr.classList.add('ars-open'); tr.style.background='#EEF4FF';
      var a=body.querySelector('[data-ars-aksi="'+tr.dataset.arsRow+'"]'); if(a) a.hidden=false; }
  }; });
  $('#arsQ').oninput=function(){ st.q=this.value; arsipDraw();
    var i=$('#arsQ'); i.focus(); i.setSelectionRange(i.value.length,i.value.length); };
  $('#arsJenis').onchange=function(){ st.tab=this.value; arsipDraw(); };
  $('#arsDari').onchange=function(){ st.dari=this.value; arsipDraw(); };
  $('#arsSampai').onchange=function(){ st.sampai=this.value; arsipDraw(); };
  $('#arsShift').onchange=function(){ st.shift=this.value; arsipDraw(); };
  $('#arsReset').onclick=function(){ st.tab=''; st.q=''; st.dari=''; st.sampai=''; st.shift=''; arsipDraw(); };
  body.querySelectorAll('[data-ars-lihat]').forEach(function(b){ b.onclick=function(){ F.arsipView[+b.dataset.arsLihat].lihat(); }; });
  body.querySelectorAll('[data-ars-print]').forEach(function(b){ b.onclick=function(){ F.arsipView[+b.dataset.arsPrint].print(); }; });
}
function rkbApprovalDetail(x){
  if(!x) return;
  var rows=x.items.map(function(it,i){
    return '<tr><td class="c"><input type="checkbox" data-ap-acc="'+i+'" checked></td><td><b>'+esc(it.barang)+'</b>'+(it.ukuran?'<div style="color:var(--muted);font-size:13px">Ukuran '+esc(it.ukuran)+'</div>':'')+(it.ket?'<div style="color:var(--muted);font-size:13px">'+esc(it.ket)+'</div>':'')+(it.link&&/^https?:\/\//.test(it.link)?'<div style="font-size:13px"><a href="'+esc(it.link)+'" target="_blank" rel="noopener">Link Referensi</a></div>':'')+rkbFotoThumbHtml(it,48)+'</td>'+
    '<td class="r num">'+n0(it.qty)+' '+esc(it.satuan)+'</td><td><input data-ap-qty="'+i+'" inputmode="decimal" value="'+esc(it.qty)+'" style="width:90px"></td></tr>'; }).join('');
  modal('Approval Dokumen · RKB '+rkbNo(x),
    '<div style="color:var(--muted);margin-bottom:12px">'+fdate(x.tgl)+' · Pengaju '+esc(x.pengaju||'-')+' · '+x.items.length+' barang. Centang barang yang di-ACC, ganti qty kalau dikurangi. Tidak dicentang berarti cancel.</div>'+
    '<div class="tbl-wrap"><table class="dense"><thead><tr><th>ACC</th><th>Barang</th><th>Qty diajukan</th><th>Qty disetujui</th></tr></thead><tbody>'+rows+'</tbody></table></div>',
    (isGlUser()&&rkbMine(x)?'<button class="btn ghost" id="rkApReject">Tolak semua</button><span class="sp"></span><button class="btn ghost" id="rkApAll">Approve Semua</button><button class="btn" id="rkApOk">Approve</button>':'<button class="btn ghost" data-close>Tutup</button>'));
  var md=$('#modalRoot .modal'); if(md) md.classList.add('m-lg'); rkbFotoPasang(md);
  if($('#rkApReject')) $('#rkApReject').onclick=function(){ confirmBox('Tolak RKB','Tolak semua barang di '+rkbNo(x)+'?',function(){
    x.approval='DITOLAK'; rkbHist(x,'Ditolak GL');
    rkbSave(F.rkb,'RKB ditolak').then(function(){ closeModal(); pgApprovalDokumen(); }).catch(fail); }); };
  if($('#rkApAll')) $('#rkApAll').onclick=function(){
    x.items.forEach(function(it){ it.qtyAwal=it.qty; });
    x.approval='APPROVED'; x.approvedBy=(S.user&&S.user.name)||x.gl; x.approvedAt=new Date().toISOString();
    rkbHist(x,'Approve Semua GL ('+x.items.length+' barang)');
    rkbSave(F.rkb,'RKB '+rkbNo(x)+' di-approve semua').then(function(){ closeModal(); pgApprovalDokumen(); }).catch(fail); };
  if($('#rkApOk')) $('#rkApOk').onclick=function(){
    var kept=[],cancel=[];
    x.items.forEach(function(it,i){ var acc=document.querySelector('[data-ap-acc="'+i+'"]').checked;
      var q=simNum(document.querySelector('[data-ap-qty="'+i+'"]').value);
      if(acc&&q>0){ var y=JSON.parse(JSON.stringify(it)); y.qtyAwal=it.qty; y.qty=q; kept.push(y); } else cancel.push(it.barang); });
    if(!kept.length){ toast('Centang minimal 1 barang, atau Tolak semua'); return; }
    x.items=kept; x.approval='APPROVED'; x.approvedBy=(S.user&&S.user.name)||x.gl; x.approvedAt=new Date().toISOString();
    rkbHist(x,'Approve GL ('+kept.length+' barang'+(cancel.length?', cancel: '+cancel.join(', '):'')+')');
    rkbSave(F.rkb,'RKB '+rkbNo(x)+' di-approve').then(function(){ closeModal(); pgApprovalDokumen(); }).catch(fail); };
}
function pgRkbEmail(){
  var el=$('#page'); if(!el) return;
  el.innerHTML='<div class="page-h"><h2>Email RKB</h2></div><div id="rkEmailBody"><div class="empty">Memuat…</div></div>';
  runC('apiRkbEmail',S.token).then(function(v){
    $('#rkEmailBody').innerHTML='<div class="card" style="max-width:640px;padding:20px">'+
      '<div class="field"><label for="rkTo">To</label><input id="rkTo" placeholder="email@tujuan.com" value="'+esc(v.to||'')+'"></div>'+
      '<div class="field" style="margin-top:14px"><label for="rkCc">CC</label><input id="rkCc" placeholder="email@cc.com" value="'+esc(v.cc||'')+'"></div>'+
      '<p style="color:var(--muted);margin:12px 0">Bisa lebih dari satu alamat, pisahkan dengan koma.</p>'+
      '<button class="btn" id="rkSetSave">Save</button></div>';
    $('#rkSetSave').onclick=function(){
      run('apiRkbEmailSave',S.token,{to:$('#rkTo').value.trim(),cc:$('#rkCc').value.trim()})
        .then(function(){ toast('Setting email tersimpan'); }).catch(fail); };
  }).catch(fail);
}
function rkbEmailSetting(){
  runC('apiRkbEmail',S.token).then(function(v){
    modal('SETTING EMAIL RKB',
      '<div class="tf">'+fldH('rkTo','To',v.to||'')+fldH('rkCc','CC',v.cc||'')+
      '<p style="color:var(--muted);margin:0">Bisa lebih dari satu alamat, pisahkan dengan koma.</p></div>',
      '<span class="sp"></span><button class="btn" id="rkSetSave">Save</button>');
    $('#rkSetSave').onclick=function(){
      run('apiRkbEmailSave',S.token,{to:$('#rkTo').value.trim(),cc:$('#rkCc').value.trim()})
        .then(function(){ toast('Setting email tersimpan'); closeModal(); }).catch(fail); };
  }).catch(fail);
}

/* Lampiran foto barang RKB: path di item.foto, file di server. Link dan foto dua-duanya opsional. */
var rkbFotoCache={};
function rkbFotoAmbil(rel){
  if(!rel) return Promise.resolve(null);
  if(rkbFotoCache[rel]) return Promise.resolve(rkbFotoCache[rel]);
  return fetch('/api/presisi/rkb-foto?f='+encodeURIComponent(rel),{headers:{authorization:'Bearer '+S.token}})
    .then(function(rr){ if(!rr.ok) throw new Error('Foto tidak bisa dimuat'); return rr.blob(); })
    .then(function(b){ var u=URL.createObjectURL(b); rkbFotoCache[rel]=u; return u; });
}
function rkbFotoThumbHtml(it,h){
  return it&&it.foto?'<img data-rkb-foto="'+esc(it.foto)+'" alt="Lampiran foto" title="Klik untuk lihat besar" style="height:'+(h||56)+'px;max-width:120px;object-fit:cover;border:1px solid var(--line);border-radius:8px;cursor:pointer;display:block;margin-top:6px">':'';
}
function rkbFotoPasang(root){
  (root||document).querySelectorAll('img[data-rkb-foto]').forEach(function(img){
    rkbFotoAmbil(img.dataset.rkbFoto).then(function(u){ if(u) img.src=u; }).catch(function(){ img.style.display='none'; });
    img.onclick=function(e){ e.stopPropagation(); rkbFotoAmbil(img.dataset.rkbFoto).then(function(u){ if(u&&window.FCftPhotoShow) FCftPhotoShow(u); }).catch(function(er){ toast(er.message); }); };
  });
}

/* Kisaran harga RKB: ketik 10000 langsung tampil 10.000, tampil Rp. 10.000,- ; simpan angka bersih. */
function rkbHargaBersih(v){ return String(v==null?'':v).replace(/[^0-9]/g,'').replace(/^0+(?=\d)/,''); }
function rkbHargaTitik(v){ var d=rkbHargaBersih(v); return d?d.replace(/\B(?=(\d{3})+(?!\d))/g,'.'):''; }
function rkbHargaRp(v){ var t=rkbHargaTitik(v); return t?'Rp. '+t+',-':''; }
var RKB_XLS_COLS=['NAMA BARANG','UKURAN','KUANTITAS','SATUAN','PART NUMBER','KETERANGAN','KISARAN HARGA','LINK REFERENSI'];
function rkbTemplateXls(){
  var aoa=[RKB_XLS_COLS,['Camlock Type C','3 inch',2,'PCS','XXX-000-XXX','Maintenance control box',245000,'https://www.tokopedia.com/...']];
  var wb=XLSX.utils.book_new(), ws=XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols']=[{wch:32},{wch:16},{wch:12},{wch:10},{wch:18},{wch:30},{wch:16},{wch:36}];
  XLSX.utils.book_append_sheet(wb,ws,'RKB');
  var info=XLSX.utils.aoa_to_sheet([['TEMPLATE RKB'],[],['• Satu baris = satu barang. Baris contoh hapus/ganti.'],
    ['• NAMA BARANG dan KUANTITAS wajib. Kolom lain boleh kosong, termasuk LINK REFERENSI.'],
    ['• Lampiran foto tidak dari Excel: tambah lewat form RKB per barang.'],
    ['• Nama sheet bebas, yang dibaca sheet pertama. Baris kosong dilewati.']]);
  info['!cols']=[{wch:80}]; XLSX.utils.book_append_sheet(wb,info,'PETUNJUK');
  XLSX.writeFile(wb,'TEMPLATE_RKB.xlsx');
}
function rkbParseXls(aoa){
  var norm=function(v){ return String(v==null?'':v).trim().toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim(); };
  var alias={'NAMA BARANG':'barang','BARANG':'barang','UKURAN':'ukuran','UKURAN DIMENSI':'ukuran','DIMENSI':'ukuran',
    'KUANTITAS':'qty','JUMLAH':'qty','QTY':'qty','SATUAN':'satuan','PART NUMBER':'part','NOMOR KOMPONEN':'part',
    'KETERANGAN':'ket','KETERANGAN TAMBAHAN':'ket','KISARAN HARGA':'harga','ESTIMASI HARGA':'harga','HARGA':'harga',
    'LINK REFERENSI':'link','LINK':'link','REFERENSI':'link'};
  var hi=-1,map={};
  for(var i=0;i<Math.min(aoa.length,10);i++){ var m={},n=0;
    (aoa[i]||[]).forEach(function(c,j){ var k=alias[norm(c)]; if(k&&m[k]==null){ m[k]=j; n++; } });
    if(m.barang!=null&&n>=2){ hi=i; map=m; break; } }
  if(hi<0) return {items:[],rusak:['Header tidak ketemu. Pakai template: kolom pertama NAMA BARANG.']};
  var items=[],rusak=[];
  for(var r=hi+1;r<aoa.length;r++){ var row=aoa[r]||[];
    var get=function(k){ return map[k]==null?'':String(row[map[k]]==null?'':row[map[k]]).trim(); };
    if(!row.some(function(c){ return String(c==null?'':c).trim(); })) continue;
    var barang=get('barang'), qty=simNum(get('qty'));
    if(!barang){ rusak.push('Baris '+(r+1)+': nama barang kosong'); continue; }
    if(!(qty>0)){ rusak.push('Baris '+(r+1)+' ('+barang+'): kuantitas tidak valid'); continue; }
    items.push({dept:'SCM-FUEL',unit:'-',barang:barang,ukuran:get('ukuran'),qty:qty,
      satuan:get('satuan')||'PCS',part:get('part'),ket:get('ket'),harga:rkbHargaBersih(get('harga')),link:get('link'),
      foto:'',idss6:'',eta:'',tglDatang:'',synced:false,terima:0});
  }
  return {items:items,rusak:rusak};
}
function rkbDetail(x,sel){
  if(!x) return;
  sel=(sel==null?0:sel);
  var info=function(l,v){ return '<div style="flex:1;border:1px solid var(--line);padding:10px 14px"><div style="color:var(--muted);font-size:12px">'+l+'</div><b>'+v+'</b></div>'; };
  var items=x.items.map(function(it,i){
    var ist=(Number(it.terima)||0)>=(Number(it.qty)||0)?'CLOSE':(Number(it.terima)||0)>0?'OUTSTANDING':rkbStatus(x);
    return '<div data-rkb-sel="'+i+'" style="border:1px solid '+(i===sel?'var(--acc,#2563eb)':'var(--line)')+';border-radius:10px;padding:12px 14px;margin-bottom:10px;cursor:pointer;position:relative">'+
      '<span style="position:absolute;top:0;right:0">'+rkbChip(ist)+'</span><b>'+esc(it.barang)+'</b>'+
      '<div style="color:var(--muted);font-size:13px;margin-top:3px">'+(it.ukuran?'Ukuran '+esc(it.ukuran)+' · ':'')+
      'Qty '+n0(it.qty)+' '+esc(it.satuan)+' · Diterima '+n0(it.terima||0)+'</div>'+
      '<div style="color:var(--muted);font-size:13px">'+(it.harga?'Kisaran '+rkbHargaRp(it.harga)+' · ':'')+'ETA '+(it.eta?fdate(it.eta):'-')+'</div>'+
      '<div style="margin-top:4px">'+(it.link?(/^https?:\/\//.test(it.link)?'<a href="'+esc(it.link)+'" target="_blank" rel="noopener">Link Referensi</a>'
        :'<span style="color:var(--muted);font-size:13px">'+esc(it.link)+'</span>'):'')+rkbFotoThumbHtml(it,56)+'</div></div>';
  }).join('');
  var it=x.items[sel]||{};
  var panel='<div style="border:1px solid var(--line);border-radius:10px;padding:16px"><b>'+esc(it.barang||'')+'</b>'+
    '<div style="margin-top:14px;display:flex;flex-direction:column;gap:10px;font-size:14px">'+
    '<label>ID SS6<br><input data-rkb-idss6="'+sel+'" placeholder="ID SS6" value="'+esc(it.idss6||'')+'" style="width:100%"></label>'+
    '<div>ETA : <b>'+(it.eta?fdate(it.eta):'-')+'</b></div>'+
    '<div>Barang diterima : <b>'+n0(it.terima||0)+' / '+n0(it.qty)+' '+esc(it.satuan||'')+'</b></div>'+
    (it.ket?'<div>Keterangan : '+esc(it.ket)+'</div>':'')+
    (it.part?'<div>Part number : '+esc(it.part)+'</div>':'')+
    (it.foto?'<div>Lampiran foto'+rkbFotoThumbHtml(it,120)+'</div>':'')+
    '<button class="btn sm ghost" data-rkb-terima="'+sel+'" style="align-self:flex-start">Barang datang</button></div></div>';
  modal('Informasi Pengajuan RKB',
    '<div style="color:var(--muted);margin-bottom:12px">RKB Nomor '+esc(rkbNo(x))+'</div>'+
    '<div style="border:1px solid var(--line);border-radius:8px;text-align:center;padding:8px;margin-bottom:12px"><b>Informasi Umum</b></div>'+
    '<div style="display:flex;margin-bottom:14px">'+info('Pemohon RKB',esc(x.pengaju||'-'))+info('Departemen','SCM-FUEL')+
    info('Status',rkbChip(rkbStatus(x)))+info('Tanggal Pengajuan',fdate(x.tgl))+info('Total Barang',x.items.length+' Jenis')+'</div>'+
    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start"><div>'+items+'</div>'+panel+'</div><div id="rkQrRkb"></div>'+rkbHistHtml(x),
    '<button class="btn ghost" id="rkEdit">Edit</button><span class="sp"></span>'+(rkbPending(x)&&rkbMine(x)?'<button class="btn" id="rkApprove">Approve</button>':'')+(rkbPending(x)||x.approval==='DITOLAK'?rkbLockBtn('Kirim Email')+rkbLockBtn('PRINT BA'):'<button class="btn ghost" id="rkEmail">Kirim Email</button><button class="btn" id="rkPrint">PRINT BA</button>'));
  var md=$('#modalRoot .modal'); if(md) md.classList.add('m-lg');
  rkbFotoPasang(md);
  rkbQrs(x,76).then(function(q){ var el=$('#rkQrRkb'); if(el) el.innerHTML=ttdRowHtml(q.list,q.qr); });
  if($('#rkPrint')) $('#rkPrint').onclick=function(){ rkbPrint(x); };
  if($('#rkEmail')) $('#rkEmail').onclick=function(){ rkbEmail(x); };
  $('#rkEdit').onclick=function(){ rkbForm(x); };
  if($('#rkApprove')) $('#rkApprove').onclick=function(){ rkbApprovalDetail(x); };
  document.querySelectorAll('[data-rkb-sel]').forEach(function(c){ c.onclick=function(e){
    if(e.target.tagName==='A') return; rkbDetail(x,+c.dataset.rkbSel); }; });
  document.querySelectorAll('[data-rkb-terima]').forEach(function(b){ b.onclick=function(){ rkbTerima(x,+b.dataset.rkbTerima); }; });
  document.querySelectorAll('[data-rkb-idss6]').forEach(function(inp){ inp.onchange=function(){
    x.items[+inp.dataset.rkbIdss6].idss6=inp.value.trim();
    rkbSave(F.rkb,'ID SS6 tersimpan').then(function(){
      var y=F.rkb.filter(function(z){return z.id===x.id;})[0]; if(y) rkbDetail(y,sel); }).catch(fail); }; });
}
function rkbNextNo(list,tgl){
  var m=(tgl||'').slice(0,7);
  var mx=list.filter(function(x){return (x.tgl||'').slice(0,7)===m;})
             .reduce(function(a,x){return Math.max(a,+x.no||0);},0);
  return mx+1;
}
function rkbForm(x){
  var list=F.rkb||[], isNew=!x;
  x=x?JSON.parse(JSON.stringify(x)):{sheet:true,approval:'MENUNGGU',hist:[],id:'rkb-'+Date.now(),tgl:fuToday(),no:0,pengaju:(S.user&&S.user.name)||'',gl:'',dept:'SCM-FUEL',proyek:'Girimulya',ss6:false,eta:'',items:[]};
  if(isNew){ try{ var dr=JSON.parse(localStorage.getItem('fc_rkb_draft')||'null'); if(dr&&dr.items&&dr.items.length){ x.tgl=dr.tgl||x.tgl; x.gl=dr.gl||''; x.items=dr.items; setTimeout(function(){toast('Draft RKB dipulihkan ('+dr.items.length+' barang)');},300); } }catch(e){} }
  if(isNew) x.no=rkbNextNo(list,x.tgl);
  var items=(x.items||[]).filter(function(it){return it.barang;}), editI=-1, curFoto='';
  var fld=function(id,lab,ph){ return '<div class="field"><label for="'+id+'">'+lab+'</label><input id="'+id+'" placeholder="'+ph+'"></div>'; };
  modal(isNew?'Tambah Pengajuan RKB':'Edit Pengajuan RKB',
    '<div class="tf"><div class="tf-g3">'+fldH('rkTgl','Tanggal pengajuan',x.tgl,{type:'date'})+
    '<div class="field"><label for="rkGl">Diperiksa oleh (GL Fuel)</label><select id="rkGl">'+(x.gl?'<option selected>'+esc(x.gl)+'</option>':'<option value="">Memuat GL…</option>')+'</select></div></div>'+
    '<div class="tf-lb">No RKB: <b id="rkNo">'+esc(rkbNo(x))+'</b></div>'+
    '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:4px 0 12px"><button type="button" class="btn sm ghost" id="rkTpl">Download Template Excel</button>'+
    '<button type="button" class="btn sm ghost" id="rkUpl">Upload RKB Excel</button>'+
    '<input type="file" id="rkUplFile" accept=".xlsx,.xls,.csv" style="display:none"></div><div id="rkUplMsg" style="font-size:13px;margin-bottom:8px"></div>'+
    '<div class="rk-form-grid" style="display:grid;grid-template-columns:1.2fr 1fr;gap:16px;align-items:start">'+
    '<div style="border:1px solid var(--line);border-radius:10px;padding:16px;display:flex;flex-direction:column;gap:12px">'+
    fld('riBarang','Nama Barang','e.g. Camlock Type C')+
    '<div class="tf-g3">'+fld('riUkuran','Ukuran / Dimensi','e.g. 3 inch')+fld('riQty','Jumlah','min 1')+fld('riSatuan','Satuan','PCS')+'</div>'+
    fld('riKet','Keterangan Tambahan','e.g. Maintenance control box')+
    fld('riPart','Nomor Komponen * Optional','e.g. XXX-000-XXX')+
    fld('riHarga','Estimasi Harga','e.g. 245.000')+
    fld('riLink','Link Referensi * Optional','e.g. https://www.tokopedia.com/...')+
    '<div class="field"><label for="riFoto">Lampiran Foto * Optional</label><input type="file" id="riFoto" accept="image/*">'+
    '<div id="riFotoPrev" style="margin-top:6px"></div></div>'+
    '<button type="button" class="btn ghost" id="rkAdd" style="align-self:flex-end">Tambah Barang</button></div>'+
    '<div style="border:1px solid var(--line);border-radius:10px;padding:16px;background:var(--surface-muted,#f9fafb)"><b id="rkListN"></b><div id="rkList" style="margin-top:12px"></div></div></div></div>',
    (isNew?'':'<button class="btn ghost" id="rkDel2">Hapus RKB</button>')+'<span class="sp"></span><button class="btn" id="rkSave">Save</button>');
  var md=$('#modalRoot .modal'); if(md) md.classList.add('m-lg');
  var del2=$('#rkDel2'); if(del2) del2.onclick=function(){ confirmBox('Hapus RKB','Hapus '+rkbNo(x)+' ('+items.length+' barang)?',function(){
    rkbSave(F.rkb.filter(function(y){return y.id!==x.id;}),'RKB dihapus').then(closeModal).catch(fail); }); };
  bauGl().then(function(gs){ var sel=$('#rkGl'); if(!sel) return;
    sel.innerHTML='<option value="">— pilih GL Fuel —</option>'+(gs||[]).map(function(g){
      return '<option'+(g.nama===x.gl?' selected':'')+'>'+esc(g.nama)+'</option>'; }).join('');
    if(x.gl&&!(gs||[]).some(function(g){return g.nama===x.gl;}))
      sel.innerHTML+='<option selected>'+esc(x.gl)+'</option>'; });
  var draw=function(){
    if(isNew){ try{ localStorage.setItem('fc_rkb_draft',JSON.stringify({tgl:($('#rkTgl')||{}).value||x.tgl,gl:($('#rkGl')||{}).value||x.gl||'',items:items})); }catch(e){} }
    $('#rkListN').textContent='Barang ditambahkan ('+items.length+')';
    $('#rkList').innerHTML=items.map(function(it,i){
      return '<div style="border:1px solid var(--line);border-radius:10px;padding:12px;margin-bottom:10px;background:var(--surface,#fff);position:relative">'+
      '<button type="button" data-rk-del="'+i+'" title="Hapus barang" style="position:absolute;top:8px;right:10px;border:0;background:none;cursor:pointer;font-size:16px">×</button>'+
      '<b>'+esc(it.barang)+'</b><div style="color:var(--muted);font-size:13px;margin-top:3px">Qty '+n0(it.qty)+' '+esc(it.satuan||'PCS')+
      (it.harga?' · Kisaran '+rkbHargaRp(it.harga):'')+'</div>'+
      (it.link?'<div style="font-size:13px;margin-top:3px"><a href="'+esc(it.link)+'" target="_blank" rel="noopener">Link Referensi</a></div>':'')+rkbFotoThumbHtml(it,48)+
      '<button type="button" class="btn sm ghost" data-rk-edit="'+i+'" style="margin-top:8px">Edit</button></div>'; }).join('')||'<div class="empty">Belum ada barang</div>';
    rkbFotoPasang($('#rkList'));
    document.querySelectorAll('[data-rk-del]').forEach(function(b){ b.onclick=function(){ var di=+b.dataset.rkDel; items.splice(di,1); if(editI===di) editI=-1; else if(editI>di) editI--; draw(); }; });
    document.querySelectorAll('[data-rk-edit]').forEach(function(b){ b.onclick=function(){ var it=items[+b.dataset.rkEdit]; editI=+b.dataset.rkEdit;
      $('#riBarang').value=it.barang||''; $('#riUkuran').value=it.ukuran||''; $('#riQty').value=it.qty==null?'':it.qty;
      $('#riSatuan').value=it.satuan||'PCS'; $('#riKet').value=it.ket||''; $('#riPart').value=it.part||'';
      $('#riHarga').value=rkbHargaTitik(it.harga); $('#riLink').value=it.link||''; curFoto=it.foto||''; $('#riFoto').value=''; fotoPrev(); $('#rkAdd').textContent='Simpan Barang'; }; });
  };

  var fotoPrev=function(){
    var el=$('#riFotoPrev'); if(!el) return;
    el.innerHTML=curFoto?'<img data-rkb-foto="'+esc(curFoto)+'" alt="Lampiran foto" style="height:72px;max-width:160px;object-fit:cover;border:1px solid var(--line);border-radius:8px;cursor:pointer;display:block">'+
      '<button type="button" class="btn sm ghost" id="riFotoDel" style="margin-top:6px">Hapus foto</button>':'';
    rkbFotoPasang(el);
    var d=$('#riFotoDel'); if(d) d.onclick=function(){ curFoto=''; $('#riFoto').value=''; fotoPrev(); };
  };
  $('#riFoto').onchange=function(){
    var f=this.files&&this.files[0]; if(!f){ return; }
    var rd=new FileReader();
    rd.onload=function(){
      fetch('/api/presisi/rkb-foto',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+S.token},body:JSON.stringify({image:rd.result})})
        .then(function(rr){ if(!rr.ok) return rr.json().catch(function(){return {};}).then(function(j){ throw new Error(j.error||('HTTP '+rr.status)); }); return rr.json(); })
        .then(function(j){ curFoto=j.foto; rkbFotoCache[curFoto]=rd.result; fotoPrev(); toast('Foto lampiran tersimpan'); })
        .catch(function(e){ toast(e.message); });
    };
    rd.readAsDataURL(f);
  };
  $('#riHarga').oninput=function(){ var t=rkbHargaTitik(this.value); if(this.value!==t) this.value=t; };
  $('#rkTpl').onclick=function(){ rkbTemplateXls(); };
  $('#rkUpl').onclick=function(){ $('#rkUplFile').click(); };
  $('#rkUplFile').onchange=function(){
    var f=this.files&&this.files[0]; this.value=''; if(!f) return;
    var rd=new FileReader();
    rd.onload=function(e){ try{
      var wb=XLSX.read(new Uint8Array(e.target.result),{type:'array'});
      var aoa=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,defval:'',raw:true});
      var hasil=rkbParseXls(aoa);
      hasil.items.forEach(function(it){ items.push(it); });
      draw();
      var msg=hasil.items.length+' barang terbaca dari Excel, cek di daftar samping lalu Save.';
      if(hasil.rusak.length) msg+=' '+hasil.rusak.length+' baris dilewati: '+hasil.rusak.slice(0,5).join('; ')+(hasil.rusak.length>5?'; …':'');
      $('#rkUplMsg').textContent=msg; toast(msg,6000);
    }catch(er){ toast('File Excel tidak bisa dibaca: '+er.message); } };
    rd.readAsArrayBuffer(f);
  };
  draw();
  $('#rkAdd').onclick=function(){
    var barang=$('#riBarang').value.trim(); if(!barang){ toast('Nama barang wajib diisi'); return; }
    var old=editI>=0?items[editI]:{};
    var it={dept:'SCM-FUEL',unit:'-',barang:barang,ukuran:$('#riUkuran').value.trim(),
      qty:simNum($('#riQty').value)||1,satuan:$('#riSatuan').value.trim()||'PCS',
      part:$('#riPart').value.trim(),ket:$('#riKet').value.trim(),harga:rkbHargaBersih($('#riHarga').value),
      link:$('#riLink').value.trim(),foto:curFoto||'',idss6:old.idss6||'',eta:old.eta||'',tglDatang:old.tglDatang||'',synced:!!old.synced,terima:old.terima||0};
    if(editI>=0) items[editI]=it; else items.push(it);
    editI=-1; ['riBarang','riUkuran','riQty','riKet','riPart','riHarga','riLink'].forEach(function(id){ $('#'+id).value=''; });
    $('#riSatuan').value='PCS'; curFoto=''; $('#riFoto').value=''; fotoPrev(); $('#rkAdd').textContent='Tambah Barang'; draw(); };
  $('#rkTgl').onchange=function(){ if(isNew){ x.tgl=this.value; x.no=rkbNextNo(list,x.tgl); $('#rkNo').textContent=rkbNo(x); } };
  $('#rkSave').onclick=function(){
    if($('#riBarang').value.trim()) $('#rkAdd').onclick();
    x.tgl=$('#rkTgl').value; if(isNew){ x.pengaju=(S.user&&S.user.name)||x.pengaju; x.jabatan=(S.user&&S.user.jabatan)||''; }
    x.gl=($('#rkGl')&&$('#rkGl').value)||x.gl||''; x.proyek=x.proyek||'Girimulya';
    if(!x.tgl){ toast('Tanggal wajib diisi'); return; }
    if(!x.gl){ toast('Pilih GL Fuel dulu'); return; }
    if(!items.length){ toast('Tambah minimal 1 barang'); return; }
    x.items=items;
    if(isNew){ x.approval='MENUNGGU'; rkbHist(x,'RKB dibuat, menunggu approval '+x.gl); }
    else if(x.approval==='APPROVED'){ x.approval='MENUNGGU'; rkbHist(x,'RKB diubah, menunggu approval ulang '+x.gl); }
    if(isNew) x.no=rkbNextNo(list,x.tgl);
    var next=isNew?list.concat([x]):list.map(function(y){ return y.id===x.id?x:y; });
    var b=this; b.disabled=true;
    rkbSave(next,'RKB '+rkbNo(x)+' tersimpan').then(function(){ try{localStorage.removeItem('fc_rkb_draft');}catch(e){} closeModal(); }).catch(function(e){ b.disabled=false; fail(e); });
  };
}
function rkbEta(x){
  modal('ETA · '+rkbNo(x),
    '<div class="tf">'+fldH('rkEta','ETA barang datang',x.eta||'',{type:'date'})+'</div>',
    '<button class="btn ghost" data-close>Batal</button><span class="sp"></span><button class="btn" id="rkEtaSave">Save</button>');
  $('#rkEtaSave').onclick=function(){ x.eta=$('#rkEta').value;
    rkbSave(F.rkb,'ETA '+rkbNo(x)+' diperbarui').then(closeModal).catch(fail); };
}
function rkbTerima(x,i){
  var it=x.items[i];
  modal('BARANG DATANG',
    '<div class="tf"><p style="margin:0 0 12px"><b>'+esc(it.barang)+'</b><br>Qty RKB '+n0(it.qty)+' '+esc(it.satuan)+
    ' · sudah diterima '+n0(it.terima||0)+' · sisa '+n0(Math.max(0,it.qty-(it.terima||0)))+'</p>'+
    fldH('rkEtaTgl','ETA tgl',it.eta||'',{type:'date'})+
    fldH('rkTglDatang','Barang diterima tgl',it.tglDatang||'',{type:'date'})+
    fldH('rkTerima','Qty',it.terima||0,{num:1})+'</div>',
    '<span class="sp"></span><button class="btn" id="rkTerimaSave">Save</button>');
  $('#rkTerimaSave').onclick=function(){
    it.eta=$('#rkEtaTgl').value; it.tglDatang=$('#rkTglDatang').value;
    it.terima=simNum($('#rkTerima').value);
    var lengkap=x.items.every(function(z){ return (Number(z.terima)||0)>=(Number(z.qty)||0); });
    x.tglDatang=lengkap?(it.tglDatang||x.tglDatang||fuToday()):'';
    var st=it.terima>=it.qty?'CLOSE':'OUTSTANDING';
    rkbSave(F.rkb,it.barang+' '+st).then(function(){
      var y=F.rkb.filter(function(z){return z.id===x.id;})[0]; if(y) rkbDetail(y); }).catch(fail); };
}
function rkbDateEn(d){ var M=['January','February','March','April','May','June','July','August','September','October','November','December'];
  return (+d.slice(8,10))+' '+M[(+d.slice(5,7))-1]+' '+d.slice(0,4); }
function rkbQrs(x,px){
  var no=rkbNo(x), per='Rencana Kebutuhan Barang (RKB) SCM-FUEL';
  var created=(x.hist&&x.hist[0]&&x.hist[0].t)||x.tgl;
  var list=[{kunci:'RKB|'+x.id+'|dibuat',no:no,perihal:per,nama:x.pengaju,jabatan:x.jabatan||'Admin Fuel',waktu:created}];
  if(x.approval==='APPROVED') list.push({kunci:'RKB|'+x.id+'|gl',no:no,perihal:per,nama:x.approvedBy||x.gl,jabatan:'GL Fuel',waktu:x.approvedAt});
  return ttdQrs(list,px||72).then(function(qr){ return {list:list,qr:qr}; });
}
function rkbPrintHtml(x,printNo,qr){ qr=qr||{}; var bw=baWordingCustom('rkb',{});
  var cap='<div class="capwrap">'+(qr['RKB|'+x.id+'|gl']||'<span class="cap">APPROVE</span>')+'</div>',capC='<div class="capwrap">'+(qr['RKB|'+x.id+'|dibuat']||'<span class="cap">CREATED</span>')+'</div>';   // QR tampil: stempel hijau hilang; tanpa QR stempel tetap
  /* pecah per tinggi baris (keterangan panjang = baris lebih tinggi), tanda tangan utuh di lembar terakhir */
  var pages=[], curP=[], curH=0, CAPR=150;
  x.items.forEach(function(it){
    var lines=Math.max(1,Math.ceil(String(it.barang||'').length/34),Math.ceil(String(it.ket||'').length/30));
    var rh=8+(lines-1)*4.5;
    if(curP.length&&curH+rh>CAPR){ pages.push(curP); curP=[]; curH=0; }
    curP.push(it); curH+=rh;
  });
  if(curP.length||!pages.length) pages.push(curP);
  var lastItems=pages[pages.length-1];
  var lastH=lastItems.reduce(function(a,it){ return a+8+(Math.max(1,Math.ceil(String(it.barang||'').length/34),Math.ceil(String(it.ket||'').length/30))-1)*4.5; },0);
  if(lastItems.length&&lastH>130) pages.push([]); /* ba-penutup: tanda tangan ikut lembar sama bila muat (ambang lama 118 bikin lembar tanda tangan nyaris kosong), lembar sendiri hanya bila benar tidak muat */
  var per=0; /* nomor baris lanjut antar lembar dihitung dari isi lembar sebelumnya */
  var html=pages.map(function(items,pi){
    var rows=items.map(function(it,i){
      return '<tr><td class="c">'+(pages.slice(0,pi).reduce(function(a,q){return a+q.length;},0)+i+1)+'</td><td class="c">'+esc(it.dept||x.dept)+'</td><td class="c">'+esc(it.unit||'-')+'</td>'+
        '<td>'+esc(it.barang+(it.ukuran?' '+it.ukuran:''))+'</td><td class="c">'+n0(it.qty)+'</td><td class="c">'+esc(it.satuan)+'</td><td>'+esc(it.ket)+'</td></tr>';
    }).join('');
    var last=pi===pages.length-1;
    var body='<h1>RENCANA KEBUTUHAN BARANG</h1><div class="no">NO. RKB : '+esc(rkbNo(x))+'</div>'+
      '<div class="meta"><span>DATE &nbsp;: '+rkbDateEn(x.tgl)+'</span><span>Proyek &nbsp;: '+esc((x.proyek||'Girimulya').toUpperCase())+'<br>Halaman : '+(pi+1)+' / '+pages.length+'</span></div>'+
      '<table class="it"><thead><tr><th>NO.</th><th>DEPARTEMEN</th><th>UNIT / ALAT</th><th>NAMA BARANG</th><th colspan="2">JUMLAH</th><th>KETERANGAN</th></tr></thead>'+
      '<tbody>'+rows+'<tr class="bar"><td colspan="7"></td></tr></tbody></table>'+
      (last?'<table class="sg"><tr><td>Dibuat oleh,</td><td>Diperiksa oleh,</td><td>Diketahui,</td><td>Di Proses,</td></tr>'+
      '<tr><td class="sp">'+capC+'</td><td class="sp">'+cap+'</td><td class="sp"></td><td class="sp"></td></tr>'+
      '<tr><td><div class="nm" style="'+sigNameStyle(x.pengaju||'-',13.3,18)+'">'+esc(x.pengaju||'-')+'</div></td><td><div class="nm" style="'+sigNameStyle(x.gl||'Bagus Prayogo',13.3,18)+'">'+esc(x.gl||'Bagus Prayogo')+'</div></td>'+
      '<td><div class="nm" style="'+sigNameStyle('Eko Arianto',13.3,18)+'">Eko Arianto</div></td><td><div class="nm">&nbsp;</div></td></tr>'+
       '<tr><td>'+esc(bw?bw.job(0,x.jabatan||'Admin'):(x.jabatan||'Admin'))+'</td><td>'+esc(bw?bw.job(1,'Fuel Group Leader'):'Fuel Group Leader')+'</td><td>'+esc(bw?bw.job(2,'SCM-Fuel Dept Head'):'SCM-Fuel Dept Head')+'</td><td>'+esc(bw?bw.job(3,'Purchasing'):'Purchasing')+'</td></tr></table>'+(bw&&bw.penutup?'<p>'+esc(bw.penutup)+'</p>':''):'');
    return '<div class="pg"><div class="hd"><img src="'+BA_LH.h+'"></div><div class="bd">'+body+'</div>'+
      (printNo?'<div style="position:absolute;bottom:32mm;left:14mm;right:14mm;z-index:3;font-size:7.5pt;color:#777;display:flex;justify-content:space-between"><span>PRINT-'+String(printNo).padStart(3,'0')+'</span><span>dicetak '+baTgl(new Date())+' '+p2(new Date().getHours())+':'+p2(new Date().getMinutes())+' · '+esc((S.user&&S.user.name)||'')+'</span></div>':'')+
      '<div class="ft"><img src="'+BA_LH.f+'"></div></div>';
  }).join('');
  return '<!doctype html><html><head><meta charset="utf-8"><title>'+esc(rkbNo(x))+'</title><style>'+
    '@page{size:A4 portrait;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0}'+
    'body{font-family:Calibri,Carlito,"Segoe UI",Arial,sans-serif;color:#111;-webkit-print-color-adjust:exact;print-color-adjust:exact}'+
    '.pg{position:relative;width:210mm;height:296.5mm;overflow:hidden;background:#fff;page-break-after:always;break-after:page}.pg:last-child{page-break-after:auto;break-after:auto}'+
    '.hd{position:absolute;top:0;left:0;width:210mm;height:37mm;overflow:hidden}.hd img{width:210mm;height:37mm;object-fit:contain;object-position:top center;display:block}'+
    '.ft{position:absolute;bottom:0;left:0;width:210mm;height:31mm;overflow:hidden}.ft img{position:absolute;bottom:0;left:0;width:210mm;height:31mm;object-fit:contain;object-position:bottom center;display:block}'+
    '.bd{position:absolute;top:40mm;left:14mm;right:14mm;bottom:37mm;overflow:hidden}'+
    'h1{font-size:14pt;text-align:center;text-decoration:underline;margin:0 0 4px}'+
    '.no{text-align:center;border-top:1px solid #111;border-bottom:1px solid #111;padding:4px;font-weight:600}'+
    '.meta{display:flex;justify-content:space-between;margin:8px 0;font-size:10.5pt}'+
    'table.it{width:100%;border-collapse:collapse;font-size:9.2pt}table.it th{background:#123a5f;color:#fff;padding:3px 2px;border:1px solid #123a5f}'+
    'table.it td{border:1px solid #999;padding:2px 3px}.c{text-align:center}'+
    'table.it tr.bar td{background:#123a5f;height:6mm;padding:0}'+
    '.sg{width:100%;border-collapse:collapse;margin-top:8px;font-size:10pt}.sg td{text-align:center;width:25%;vertical-align:top;padding:1px 0}'+
    '.sg .sp{height:15mm;vertical-align:middle}.sg .nm{border-bottom:1px solid #111;margin:0 4mm;padding-bottom:2px;font-weight:bold;min-height:5mm;white-space:nowrap}'+
    '.capwrap{text-align:center}.cap{display:inline-block;border:3px solid #15803d;color:#15803d;font-weight:800;'+
    'padding:5px 14px;border-radius:6px;transform:rotate(-6deg);letter-spacing:2px}'+
    '@media screen{body{background:#7d8590;padding:16px 0}.pg{margin:0 auto 16px;box-shadow:0 2px 12px rgba(0,0,0,.35)}}'+
    '</style></head><body>'+html+'</body></html>';
}
function rkbPrint(x){
  if(rkbPending(x)||x.approval==='DITOLAK'){ toast('Print BA terkunci sampai GL approve'); return; }
  var w=window.open('','_blank'); if(!w){ toast('Pop-up diblokir browser. Izinkan pop-up untuk situs ini.',6000); return; }
  var n=(x.hist||[]).filter(function(h){return h.aksi.indexOf('Print BA')===0;}).length+1;
  rkbHist(x,'Print BA ke-'+n);
  rkbSave(F.rkb,'Print BA ke-'+n+' tercatat').then(function(){
    return rkbQrs(x,72).then(function(q){ w.document.write(rkbPrintHtml(x,n,q.qr)); w.document.close(); });
  }).then(function(){
    baPrintWin(w);
  }).catch(function(e){ w.close(); fail(e); });
}
function rkbEmail(x){
  if(rkbPending(x)||x.approval==='DITOLAK'){ toast('Kirim Email terkunci sampai GL approve'); return; }
  var M=['JANUARI','FEBRUARI','MARET','APRIL','MEI','JUNI','JULI','AGUSTUS','SEPTEMBER','OKTOBER','NOVEMBER','DESEMBER'];
  var subject='PENGAJUAN RKB SCM-FUEL NO. '+String(x.no).padStart(5,'0')+' '+M[(+x.tgl.slice(5,7))-1]+' '+x.tgl.slice(0,4);
  var body='Dear Admin General SCM-FAW\n\nTerlampir Rencana Kebutuhan Barang (RKB) SCM-FUEL dengan rincian sebagai berikut :\n\n'+
    'No. RKB   : '+rkbNo(x)+'\nTanggal   : '+fdate(x.tgl)+'\nPengaju   : '+(x.pengaju||'-')+
    '\nGL Fuel   : '+(x.gl||'-')+'\n\nBarang:\n'+
    x.items.map(function(it,i){ return (i+1)+'. '+it.barang+(it.ukuran?' '+it.ukuran:'')+' - '+n0(it.qty)+' '+it.satuan; }).join('\n')+
    '\n\nLINK REFERENCE :\nhttps://docs.google.com/spreadsheets/d/1yj9Y4AZe9qyp8zazUahd5gB4nIRzLdiP9s2y3OjH1ZM/edit?gid=0#gid=0'+
    '\n\nMohon untuk dapat di ajukan dan diproses di SS6 \nPDF RKB terlampir. Terima kasih.';
  var td='border:1px solid #999;padding:6px 8px;font-size:13px';
  var htmlBody='<div style="font-family:Arial,sans-serif;font-size:14px;color:#111">'+
    '<p>Dear Admin General SCM-FAW</p><p>Terlampir Rencana Kebutuhan Barang (RKB) SCM-FUEL dengan rincian sebagai berikut :</p>'+
    '<p>No. RKB : '+esc(rkbNo(x))+'<br>Tanggal : '+esc(fdate(x.tgl))+'<br>Pengaju : '+esc(x.pengaju||'-')+
    '<br>GL Fuel : '+esc(x.gl||'-')+'</p>'+
    '<table style="border-collapse:collapse"><tr>'+
    ['No','Nama Barang','Ukuran','Qty','Satuan'].map(function(h){
      return '<th style="'+td+';background:#1f3864;color:#fff;text-align:left">'+h+'</th>'; }).join('')+'</tr>'+
    x.items.map(function(it,i){ return '<tr><td style="'+td+'">'+(i+1)+'</td><td style="'+td+'">'+esc(it.barang)+
      '</td><td style="'+td+'">'+esc(it.ukuran||'')+'</td><td style="'+td+'">'+n0(it.qty)+
      '</td><td style="'+td+'">'+esc(it.satuan)+'</td></tr>'; }).join('')+
    '</table><p>LINK REFERENCE :<br><a href="https://docs.google.com/spreadsheets/d/1yj9Y4AZe9qyp8zazUahd5gB4nIRzLdiP9s2y3OjH1ZM/edit?gid=0#gid=0">https://docs.google.com/spreadsheets/d/1yj9Y4AZe9qyp8zazUahd5gB4nIRzLdiP9s2y3OjH1ZM/edit?gid=0#gid=0</a></p>'+
    '<p>Mohon untuk dapat di ajukan dan diproses di SS6<br>PDF RKB terlampir. Terima kasih.</p></div>';
  confirmBox('Kirim Email RKB','Kirim '+rkbNo(x)+' ke To/CC di Pengaturan > EMAIL RKB?',function(){
    /* PDF email sama seperti print web: QR Dibuat/Diperiksa sesuai status,
       bukan stempel hijau. Diketahui tetap kosong (tidak ada status approval). */
    rkbQrs(x,72).then(function(q){ return run('apiRkbEmailSend',S.token,{rkbId:x.id,subject:subject,body:body,htmlBody:htmlBody,html:rkbPrintHtml(x,0,q.qr),
      filename:'RKB-'+String(x.no).padStart(5,'0')+'.pdf'}); })
      .then(function(v){ var n=(x.hist||[]).filter(function(h){return h.aksi.indexOf('Kirim Email')===0;}).length+1;
        rkbHist(x,'Kirim Email ke-'+n,v.to+(v.cc?' · CC '+v.cc:''));
        return rkbSave(F.rkb,'Email terkirim ke '+v.to); }).catch(fail); });
}
function pgFStock(){
  var m=F.stM||fuMonth(), c=F.stC||(ftCodes(true)[1]||ftCodes(true)[0]);
  /* phase 3: the same storages, grouped (maintank / support / fuel truck) instead of one long list */
  var grp=function(lab,f){ var L=stoList(f).map(function(s){return [s.kode,s.kode];}); return L.length?'<optgroup label="'+lab+'">'+opt(L,c)+'</optgroup>':''; };
  var sel='<select id="stC">'+grp('Maintank',function(s){return s.jenis==='MAINTANK';})+grp('Support',function(s){return s.jenis==='FS10';})+grp('Fuel truck',function(s){return s.jenis!=='MAINTANK'&&s.jenis!=='FS10';})+'</select>';
  $('#page').innerHTML=pageH('Stock tangki','','<span class="chip ok" id="stLive" title="Auto-refresh 15 detik">Live · 15 dtk</span> <span class="st-tools">'+sel+'<input type="month" id="stM" value="'+m+'" aria-label="Bulan"></span>')+
    '<div id="stBody"><div class="empty">Memuat…</div></div>';
  $('#stC').onchange=function(){F.stC=this.value;pgFStock();}; $('#stM').onchange=function(){F.stM=this.value;pgFStock();};
  runC('apiFuelStock',S.token,c,m).then(function(r){ if(S.page!=='fu-stock') return; liveStamp('stLive'); var T={t:0,k:0};
    var h=r.days.map(function(x){T.t+=x.terima;T.k+=x.keluar;return '<tr><td>'+fdate(x.d)+'</td><td class="r num">'+n0(x.awal)+'</td><td class="r num">'+n0(x.terima)+'</td><td class="r num">'+n0(x.keluar)+'</td><td class="r num"><b>'+n0(x.akhir)+'</b></td><td class="r num">'+bfQtyLabel(x.qty,x.qtyDate,x.qtyShift,x.qtyCarried)+'</td><td class="r">'+fdev(x.dev)+'</td><td class="r opt">'+fdev(x.perDay)+'</td></tr>';}).join('');
    var isMT=r.jenis==='MAINTANK';
    var sh=r.slots.filter(function(o){return o.terima||o.keluar||o.qty!==''||o.flowAkhir;}).map(function(o){return '<tr><td>'+fdate(o.d)+'</td><td class="c">'+o.s+(isMT?'':' / '+(o.p===1?'P1':'P2'))+'</td><td class="r num">'+n0(o.awal)+'</td><td class="r num">'+n0(o.terima)+'</td><td class="r num">'+n0(isMT?o.keluar:o.qtyFlow)+'</td><td class="r num opt">'+(isMT?'-':fn0(o.transferOut))+'</td><td class="r num"><b>'+n0(o.akhir)+'</b></td><td class="r num">'+fn0(o.qty)+'</td><td class="r">'+fdev(o.dev)+'</td>'+(isMT?'':'<td class="opt">'+esc(o.lokasi||'')+'</td>')+'</tr>';}).join('');
    /* last day with data: the last movement or the last sounding (later days of the month are carried forward) */
    var lastD=''; r.days.forEach(function(x){ if(x.terima||x.keluar) lastD=x.d>lastD?x.d:lastD; if(x.qtyDate&&x.qtyDate>lastD) lastD=x.qtyDate; });
    /* stock or a sounding carried in from an earlier month still counts as data: the label starts at the first day of this month */
    var any=r.days.some(function(x){ return Number(x.awal)||Number(x.akhir)||x.terima||x.keluar||(x.qty!==''&&x.qty!=null); });
    if(any&&r.days.length&&(!lastD||lastD<r.days[0].d)) lastD=r.days[0].d;
    var L=r.days.filter(function(x){ return lastD&&x.d<=lastD; }), last=L.length?L[L.length-1]:null;
    var qOld=function(x){ return x.qty!==''&&x.qtyDate&&x.qtyDate<x.d?sdate(x.qtyDate):''; };
    var kp='<div class="kpis k4">'+
      kpiU('Stock akhir',last?n0(last.akhir):'-',last?'L':'',last?'s/d '+fdate(last.d)+(last.qty!==''?' · aktual '+n0(last.qty)+' L'+(qOld(last)?' (sounding '+qOld(last)+')':''):''):'belum ada data bulan ini')+
      kpiU('Penerimaan',n0(T.t),'L',monthName(m))+
      kpiU('Pengeluaran',n0(T.k),'L',monthName(m))+
      kpiU('Deviasi akumulasi',last&&last.dev!==''?dev(last.dev):'-',last&&last.dev!==''?'L':'',last&&last.dev!==''?'aktual − stock akhir · '+(qOld(last)?'sounding '+qOld(last):'s/d '+sdate(last.d)):'belum ada sounding',last&&last.dev!==''&&Math.round(last.dev)?'bad':'')+'</div>';
    var chS=[{name:'Stock akhir',cls:'ch-s1',vals:L.map(function(x){return x.akhir;})},{name:'Aktual sounding',cls:'ch-s2',vals:L.map(function(x){return x.qty===''?0:x.qty;})}];
    var chart=uiCC('Stock vs aktual per hari','liter · '+monthName(m)+(lastD?' · s/d '+sdate(lastD):''),any&&L.length?chLegend(chS):'',
      any&&L.length?svgBars(L.map(function(x){return String(+x.d.slice(8,10));}),chS,{noLegend:1}):uiEmpty('Tidak ada gerakan dan sounding','Storage '+esc(r.code)+' tidak punya data pada '+monthName(m)+'.'));
    var t1='<div class="card tc'+tcCls('stD')+'"><h3><span>Per hari · '+esc(r.code)+' · '+monthName(m)+'</span><span class="tools">'+tcBtn('stD')+'</span></h3><div class="tbl-wrap"><table class="dense"><thead><tr><th>Tanggal</th><th>Stock awal</th><th>Penerimaan</th><th>Pengeluaran</th><th>Stock akhir</th><th>Aktual (qty)</th><th>Deviasi</th><th class="opt">D/day</th></tr></thead><tbody>'+h+'</tbody><tfoot><tr><td>TOTAL</td><td></td><td class="r num">'+n0(T.t)+'</td><td class="r num">'+n0(T.k)+'</td><td colspan="3"></td><td class="opt"></td></tr></tfoot></table></div></div>';
    var t2='<div class="card tc'+tcCls('stS')+'"><h3><span>Rincian per shift'+(isMT?'':' / pengisian')+'</span><span class="tools">'+tcBtn('stS')+'</span></h3><div class="tbl-wrap"><table class="dense"><thead><tr><th>Tanggal</th><th>Shift</th><th>Stock awal</th><th>Terima</th><th>'+(isMT?'Transfer ke FT':'Qty flow')+'</th><th class="opt">Transfer out</th><th>Stock akhir</th><th>Aktual</th><th>Deviasi</th>'+(isMT?'':'<th class="opt">Lokasi</th>')+'</tr></thead><tbody>'+(sh||'<tr><td colspan="10" class="empty">Belum ada transaksi</td></tr>')+'</tbody></table></div></div>';
    $('#stBody').innerHTML=kp+chart+
      (any&&L.length?t1+t2:'<details class="mini" data-keep="stZero" data-pr-open'+keepOpen('stZero')+'><summary>Lihat tabel (semua nol)</summary>'+t1+t2+'</details>');
  }).catch(fail);
}

/* ================== REPORT: MONTHLY ================== */
function pgFMonthly(){
  var m=F.moM||fuMonth();
  $('#page').innerHTML=pageH('Monthly report','','<button type="button" class="btn" id="moExport">Export Excel</button>')+
    uiFilter({aria:'Filter monthly report',cls:'rp-fb',fields:[uiFld('Bulan','<input type="month" id="moM" value="'+m+'">')],metaId:'moMeta',meta:monthName(m)})+
    '<div id="moBody"><div class="empty">Memuat…</div></div>';
  $('#moM').onchange=function(){F.moM=this.value;pgFMonthly();};
  $('#moExport').onclick=function(){ moExport(m); };
  runC('apiFuelMonthly',S.token,m).then(function(r){
    var sup=r.transportirs||r.suppliers, ft=r.ftCodes, act=r.rows.filter(function(x){return x.terima||x.totKeluar||x.aktual!==''||Number(x.akhir);});
    var T={terima:0,keluar:0,sup:{},ft:{}}; sup.forEach(function(k){T.sup[k]=0;}); ft.forEach(function(k){T.ft[k]=0;});
    /* phase 3: the pengeluaran column of a FT with no pengeluaran this month is squeezed until "Kolom lengkap" (cells stay for Export) */
    var ftUsed={}; r.rows.forEach(function(x){ ft.forEach(function(k){ if(x.keluar[k]) ftUsed[k]=1; }); });
    var oc=function(k){ return ftUsed[k]?'':' optc'; }, nIdle=ft.filter(function(k){return !ftUsed[k];}).length;
    var h=r.rows.map(function(x){ T.terima+=x.terima; T.keluar+=x.totKeluar; sup.forEach(function(k){T.sup[k]+=x.sup[k]||0;}); ft.forEach(function(k){T.ft[k]+=x.keluar[k]||0;});
      return '<tr><td>'+fdate(x.d)+'</td><td class="r num">'+n0(x.awal)+'</td>'+sup.map(function(k){return '<td class="r num">'+fn0(x.sup[k]||'')+'</td>';}).join('')+'<td class="r num"><b>'+n0(x.terima)+'</b></td>'+
        ft.map(function(k){return '<td class="r num'+oc(k)+'">'+(x.keluar[k]?n0(x.keluar[k]):'')+'</td>';}).join('')+'<td class="r num"><b>'+n0(x.totKeluar)+'</b></td><td class="r num"><b>'+n0(x.akhir)+'</b></td><td class="r num">'+bfQtyLabel(x.aktual,x.aktualDate,x.aktualShift,x.aktualCarried)+(x.aktual!==''&&x.aktualCount<x.aktualTotal?'<br><small class="mu">'+x.aktualCount+'/'+x.aktualTotal+' storage</small>':'')+'</td><td class="r">'+fdev(x.dev)+'</td><td class="r">'+fdev(x.perDay)+'</td><td class="c">'+(x.dev===''||!x.akhir?'-':fpct(x.dev/x.akhir))+'</td></tr>';}).join('');
    var last=act.length?act[act.length-1]:null;
    /* label only: the last day with data (movement or the last sounding), not the last row of the month the numbers are carried to */
    var lastD=''; r.rows.forEach(function(x){ if((x.terima||x.totKeluar)&&x.d>lastD) lastD=x.d; if(x.aktualDate&&x.aktualDate>lastD) lastD=x.aktualDate; });
    /* a sounding from an earlier month (no movement yet this month): the label starts at the first day of this month */
    if(lastD&&r.rows.length&&lastD<r.rows[0].d) lastD=r.rows[0].d; else if(!lastD&&last&&r.rows.length) lastD=r.rows[0].d;
    var asOf=last?(lastD&&lastD<last.d?lastD:last.d):'';
    var val=r.validasi.filter(function(v){return v.f1||v.f2||v.s1||v.s2;}).map(function(v){var d1=r.hasShift?v.f1-v.s1:'',d2=r.hasShift?v.f2-v.s2:''; var ok=r.hasShift&&Math.round(d1)===0&&Math.round(d2)===0;
      return '<tr><td>'+fdate(v.d)+'</td><td class="r num">'+n0(v.f1)+'</td><td class="r num">'+(r.hasShift?n0(v.s1):'-')+'</td><td class="r">'+(r.hasShift?dev(d1):'-')+'</td><td class="r num">'+n0(v.f2)+'</td><td class="r num">'+(r.hasShift?n0(v.s2):'-')+'</td><td class="r">'+(r.hasShift?dev(d2):'-')+'</td><td class="c">'+(r.hasShift?(ok?chip('SESUAI','ok'):chip('CEK','bad')):chip('-','mute'))+'</td></tr>';}).join('');
    var pf=r.perFt.filter(function(x){return x.flow||x.ss6;}).map(function(x){var dd=x.flow-x.ss6; return '<tr><td><b>'+esc(x.kode)+'</b></td><td class="r num">'+n0(x.flow)+'</td><td class="r num">'+n0(x.ss6)+'</td><td class="r">'+dev(dd)+'</td><td class="c">'+(Math.round(dd)===0?chip('SESUAI','ok'):chip('CEK','bad'))+'</td></tr>';}).join('');
    var mt=$('#moMeta'); if(mt) mt.innerHTML=monthName(m)+' · penerimaan quantity flow vendor (Non-PO terpisah) · pengeluaran SS6 · stok administrasi vs aktual sounding'+(asOf?' · data s/d '+sdate(asOf):'');
    var L=r.rows.filter(function(x){ return lastD&&x.d<=lastD; });
    var chS=[{name:'Penerimaan',cls:'ch-sin',vals:L.map(function(x){return x.terima;})},{name:'Pengeluaran (SS6)',cls:'ch-sout',vals:L.map(function(x){return x.totKeluar;})}];
    $('#moBody').innerHTML='<div class="kpis k4">'+
        kpiU('Total penerimaan (quantity flow vendor)',n0(T.terima),'L','PPN/SADP/PPI per transportir · Non-PO terpisah '+n0(r.rows.reduce(function(a,x){return a+(x.terimaNonPo||0);},0))+' L')+
        kpiU('Total pengeluaran (SS6)',n0(T.keluar),'L','SS6 · '+(ft.length-nIdle)+' dari '+ft.length+' storage ada pengeluaran · beda basis dari pengeluaran flowmeter FT Dashboard')+
        kpiU('Stok administrasi akhir',last?n0(last.akhir):'-',last?'L':'',last?'s/d '+sdate(asOf)+(last.aktual!==''?' · stok aktual sounding '+n0(last.aktual)+' L ('+last.aktualCount+'/'+last.aktualTotal+')':' · belum ada sounding'):'',null,null,
          last&&last.aktual!==''?'Aktual dari '+last.aktualCount+' dari '+last.aktualTotal+' storage; sounding terakhir '+fdate(last.aktualDate)+' shift '+last.aktualShift:'')+
        kpiU('Selisih akumulasi',last&&last.dev!==''?dev(last.dev):'-',last&&last.dev!==''?'L':'','stok aktual sounding − stok administrasi',last&&last.dev!==''&&Math.round(last.dev)?'bad':'')+'</div>'+
      uiCC('Penerimaan vs pengeluaran per hari','liter · '+monthName(m)+(lastD?' · s/d '+sdate(lastD):''),L.length?chLegend(chS):'',
        L.length?svgBars(L.map(function(x){return String(+x.d.slice(8,10));}),chS,{noLegend:1}):uiEmpty('Belum ada data bulan ini',''))+
      '<div class="card tc mo-t'+tcCls('mo')+'"><h3><span>Rekapitulasi harian · '+monthName(m)+'</span><span class="tools">'+(nIdle?'<small class="mu">'+nIdle+' FT tanpa pengeluaran diringkas</small>':'')+tcBtn('mo')+'</span></h3><div class="tbl-wrap"><table class="dense"><thead><tr><th rowspan="2">Tanggal</th><th rowspan="2">Stok administrasi awal</th><th colspan="'+sup.length+'">Penerimaan per transportir</th><th rowspan="2">Total terima vendor (quantity flow)</th><th colspan="'+ft.length+'">Pengeluaran (SS6)</th><th rowspan="2">Total keluar</th><th rowspan="2">Stok administrasi akhir</th><th rowspan="2">Stok aktual sounding</th><th rowspan="2">Selisih</th><th rowspan="2">Daily</th><th rowspan="2">%</th></tr><tr>'+
        sup.map(function(k){return '<th>'+esc(k)+'</th>';}).join('')+ft.map(function(k){return '<th'+(ftUsed[k]?'':' class="optc"')+'>'+esc(k)+'</th>';}).join('')+'</tr></thead><tbody>'+h+'</tbody><tfoot><tr><td>TOTAL</td><td></td>'+sup.map(function(k){return '<td class="r num">'+n0(T.sup[k])+'</td>';}).join('')+'<td class="r num">'+n0(T.terima)+'</td>'+ft.map(function(k){return '<td class="r num'+oc(k)+'">'+n0(T.ft[k])+'</td>';}).join('')+'<td class="r num">'+n0(T.keluar)+'</td><td colspan="5"></td></tr></tfoot></table></div></div>'+
      '<div class="up-grid"><div class="card u-m0"><h3>Validasi flowmeter (Laporan FT) vs SS6 per shift</h3><div class="tbl-wrap">'+(r.hasShift?'':'<div class="note">Data SS6 per shift belum ada. Jalankan Hitung Ulang di modul Presisi setelah upload SS6.</div>')+'<table class="dense"><thead><tr><th>Tanggal</th><th>Flow S1</th><th>SS6 S1</th><th>Selisih</th><th>Flow S2</th><th>SS6 S2</th><th>Selisih</th><th>Status</th></tr></thead><tbody>'+(val||'<tr><td colspan="8" class="empty">Belum ada data</td></tr>')+'</tbody></table></div></div>'+
      '<div class="card u-m0"><h3>Validasi per FT (1 bulan)</h3><div class="tbl-wrap"><table class="dense"><thead><tr><th>FT</th><th>Flow (Laporan FT)</th><th>SS6</th><th>Selisih</th><th>Status</th></tr></thead><tbody>'+(pf||'<tr><td colspan="5" class="empty">Belum ada data</td></tr>')+'</tbody></table></div></div></div>';
  }).catch(fail);
}

function moExport(m){
  var a=m+'-01', last=new Date(+m.slice(0,4),+m.slice(5,7),0).getDate(), b=m+'-'+p2(last);
  loading(true,'Menyiapkan export…');
  Promise.all([runC('apiFuelList',S.token,'PENERIMAAN',a,b),runC('apiFuelList',S.token,'TRANSFER',a,b),runC('apiRkb',S.token).catch(function(){return [];})])
  .then(function(x){
    var pen=x[0]||[], trf=x[1]||[], rkb=(x[2]&&x[2].rows)||x[2]||[];
    var wb=XLSX.utils.book_new();
    var add=function(name,rows){ XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(rows.length?rows:[{Keterangan:'Tidak ada data'}]),name); };
    add('Penerimaan',pen.map(function(r){ return {Tanggal:r.TANGGAL,Shift:r.SHIFT,Transportir:r.TRANSPORTIR||'',NoPolisi:r.NOPOL||'',NoDokumen:r.NO_DOKUMEN||'',NoPO:r.NO_PO||'',Jalur:r.JALUR||'',Storage:r.STORAGE||'',FlowAwal:flowExport(r,r.START_FLOW==null?'':r.START_FLOW),FlowAkhir:flowExport(r,r.END_FLOW==null?'':r.END_FLOW),QtyFlow:(r.QTY_FLOW!==''&&r.QTY_FLOW!=null?r.QTY_FLOW:(r.START_FLOW!==''&&r.START_FLOW!=null&&r.END_FLOW!==''&&r.END_FLOW!=null?Number(r.END_FLOW)-Number(r.START_FLOW):''))}; }));
    add('Transfer',trf.map(function(r){ return {Tanggal:r.TANGGAL,Shift:r.SHIFT,Pengisian:r.PENGISIAN,Dari:r.DARI,Ke:r.KE,Jalur:r.JALUR||'',StartFlow:flowExport(r,r.START_FLOW),EndFlow:flowExport(r,r.END_FLOW),Qty:trfQty(r)}; }));
    add('Deviasi',pen.map(function(r){ return {Jenis:'Penerimaan',Tanggal:r.TANGGAL,QtyFlow:r.QTY_FLOW,DeviasiActual:r.DEV_ACT,DeviasiDO:r.DEV_DO}; }));
    var rk=[]; (Array.isArray(rkb)?rkb:[]).filter(function(y){return (y.tgl||'').slice(0,7)===m;}).forEach(function(y){
      (y.items||[]).forEach(function(it){ rk.push({Tanggal:y.tgl,NoRKB:rkbNo(y),Pengaju:y.pengaju||'',GL:y.gl||'',Barang:it.barang||'',Qty:it.qty||'',Satuan:it.satuan||''}); }); });
    add('RKB',rk);
    XLSX.writeFile(wb,'FuelCenter-'+m+'.xlsx');
    loading(false); toast('Export: FuelCenter-'+m+'.xlsx');
  }).catch(function(e){ loading(false); fail(e); });
}

/* ================== STOCK AWAL & MASTER ================== */
/* ===== IMPORT DATA EXCEL ===== */
var FU_IMP={
  STOCK_AWAL:{l:'Stock awal',cols:['STORAGE','TANGGAL','SOUNDING','QTY']},
  FT:{l:'Fuel truck',cols:['TANGGAL','SHIFT','PENGISIAN','FT','TRANSFER_IN','FLOW_AWAL','FLOW_AKHIR','SOUNDING_QTY']},
  LOKASI:{l:'Lokasi FT',cols:['TANGGAL','SHIFT','FT','LOKASI']},
  SOUNDING:{l:'Sounding tanki',cols:['TANGGAL','SHIFT','STORAGE','SOUNDING','QTY']},
  PENERIMAAN:{l:'Penerimaan',cols:['TANGGAL','SHIFT','TRANSPORTIR','NOPOL','NO_DOKUMEN','NO_PO','QTY_DO','TERRA_DEPAN','TERRA_BELAKANG','SOUND_DEPAN','SOUND_BELAKANG','SENS_DEPAN','SENS_BELAKANG','VISUAL','DENSITY','TEMP','JALUR','STORAGE','START_FLOW','END_FLOW','JAM_START','JAM_STOP','KETERANGAN']},
  TRANSFER:{l:'Transfer stock',cols:['TANGGAL','SHIFT','PENGISIAN','DARI','KE','START_FLOW','END_FLOW','KETERANGAN']}
};
var FU_IMP_INFO={
  STOCK_AWAL:['STORAGE, TANGGAL, QTY','SOUNDING'],
  FT:['TANGGAL, SHIFT, PENGISIAN, FT','TRANSFER_IN, FLOW_AWAL, FLOW_AKHIR, SOUNDING_QTY'],
  LOKASI:['TANGGAL, FT, LOKASI','SHIFT (kosong = berlaku shift 1 & 2)'],
  SOUNDING:['TANGGAL, SHIFT, STORAGE','SOUNDING, QTY'],
  PENERIMAAN:['TANGGAL, SHIFT, STORAGE, NO_DOKUMEN','Semua kolom lain. VISUAL: BERSIH / KERUH / BERAIR / LAINNYA. JAM_START / JAM_STOP format 07:30'],
  TRANSFER:['TANGGAL, SHIFT, PENGISIAN, DARI, KE, START_FLOW','END_FLOW, KETERANGAN. DARI = FS11–FS15, KE = FS10 / nomor FT']
};
var FU_ALIAS={TGL:'TANGGAL',DATE:'TANGGAL',QTY_SOUNDING:'SOUNDING_QTY',AKTUAL:'SOUNDING_QTY',FM_AWAL:'FLOW_AWAL',FM_AKHIR:'FLOW_AKHIR',FM_OUT:'FLOW_AWAL',FM_IN:'FLOW_AKHIR',IN:'TRANSFER_IN',TERIMA:'TRANSFER_IN',UNIT:'FT',TANKI:'STORAGE',KET:'KETERANGAN',DOCUMENT_RECEIPT_NUMBER:'NO_DOKUMEN',NO_DOC:'NO_DOKUMEN',DOKUMEN:'NO_DOKUMEN',PO:'NO_PO',STORAGE_LOCATION:'STORAGE',QTY_DO_LITER:'QTY_DO',DO:'QTY_DO',TEMP_C:'TEMP',TEMPERATURE:'TEMP',AKTUAL_SOUNDING_DEPAN:'SOUND_DEPAN',AKTUAL_SOUNDING_BELAKANG:'SOUND_BELAKANG',TANK_SENSITIVITY_DEPAN:'SENS_DEPAN',TANK_SENSITIVITY_BELAKANG:'SENS_BELAKANG',STOCK_AWAL_SOUNDING:'AWAL_SOUNDING',STOCK_AWAL_QTY:'AWAL_QTY',STOCK_AKHIR_SOUNDING:'AKHIR_SOUNDING',STOCK_AKHIR_QTY:'AKHIR_QTY',JAM_STAR:'JAM_START',JAM_MULAI:'JAM_START',JAM_SELESAI:'JAM_STOP',JAM_AKHIR:'JAM_STOP',JALUR_BONGKAR:'JALUR',DARI_FS:'DARI',KE_FT:'KE',FS:'DARI',PENGISIAN_KE:'PENGISIAN',START:'START_FLOW',END:'END_FLOW'};
function fuNormKey(k){ k=String(k).trim().toUpperCase().replace(/[^A-Z0-9]+/g,'_').replace(/^_|_$/g,''); return FU_ALIAS[k]||k; }
function fuJam(v){ if(v instanceof Date) return p2(v.getHours())+':'+p2(v.getMinutes()); if(typeof v==='number'&&v>=0&&v<1){var m=Math.round(v*1440);return p2(Math.floor(m/60)%24)+':'+p2(m%60);} return v; }
function fuDateKey(v){
  if(v instanceof Date) return v.getFullYear()+'-'+p2(v.getMonth()+1)+'-'+p2(v.getDate());
  if(typeof v==='number'&&v>20000){ var d=new Date(Date.UTC(1899,11,30)+Math.floor(v)*86400000); return d.getUTCFullYear()+'-'+p2(d.getUTCMonth()+1)+'-'+p2(d.getUTCDate()); } // serial Excel, tanpa geser zona waktu
  var s=String(v).trim(), m;
  if((m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return m[1]+'-'+p2(m[2])+'-'+p2(m[3]);
  if((m=s.match(/^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})/))) return m[3]+'-'+p2(m[2])+'-'+p2(m[1]);   // dd/mm/yyyy
  return s; }
/** 'yyyy-MM-dd' that is a real calendar date (2026-02-30 fails; the regex alone would pass it). */
function fuRealDate(s){ if(!/^\d{4}-\d{2}-\d{2}$/.test(s||'')) return false; var p=s.split('-'), d=new Date(+p[0],+p[1]-1,+p[2]); return d.getFullYear()===+p[0]&&d.getMonth()===+p[1]-1&&d.getDate()===+p[2]; }
function fuImpTemplate(keys){
  keys=keys||['STOCK_AWAL','FT','LOKASI','SOUNDING'];
  var wb=XLSX.utils.book_new();
  var info=[['TEMPLATE IMPORT FUELCENTER'],[],['Sheet','Kolom wajib','Kolom isi (boleh dihapus kalau tidak diubah)']].concat(keys.map(function(k){return [k.replace('_',' ')].concat(FU_IMP_INFO[k]);})).concat([[],
    ['Catatan'],['• TANGGAL format yyyy-mm-dd (contoh 2026-11-13) atau format tanggal Excel'],['• SHIFT 1 / 2'+(keys.indexOf('FT')>=0||keys.indexOf('TRANSFER')>=0?', PENGISIAN 1 / 2':'')],
    [keys.indexOf('PENERIMAAN')>=0?'• NO_DOKUMEN yang sama di-update, bukan dobel. NO_DOKUMEN kosong = selalu jadi baris baru':keys.indexOf('TRANSFER')>=0?'• Tanggal + KE (FT) + total qty (END_FLOW-START_FLOW) + START_FLOW + END_FLOW yang sama = replace data lama, bukan dobel':'• Data dengan tanggal/shift/FT yang sama di-update, bukan dobel'],
    ['• Sel kosong = nilai di web ikut dikosongkan. Kolom yang tidak mau diubah: hapus kolomnya'],['• Sheet yang tidak dipakai boleh dihapus, upload bisa satu sheet saja']]);
  var ws=XLSX.utils.aoa_to_sheet(info); ws['!cols']=[{wch:14},{wch:40},{wch:70}]; XLSX.utils.book_append_sheet(wb,ws,'PETUNJUK');
  keys.forEach(function(k){ var w=XLSX.utils.aoa_to_sheet([FU_IMP[k].cols]); w['!cols']=FU_IMP[k].cols.map(function(c){return {wch:Math.max(12,c.length+3)};});
    XLSX.utils.book_append_sheet(wb,w,k.replace('_',' ')); });
  XLSX.writeFile(wb,keys.length===1?'TEMPLATE_IMPORT_'+keys[0]+'.xlsx':'TEMPLATE_IMPORT_FUEL.xlsx');
}
function fuImportForm(keys,after){
  keys=Array.isArray(keys)?keys:['STOCK_AWAL','FT','LOKASI','SOUNDING'];
  modal(keys.length===1&&FU_IMP[keys[0]]&&(keys[0]==='PENERIMAAN'||keys[0]==='TRANSFER')?'IMPORT '+(keys[0]==='TRANSFER'?'TRANSFER STOCK':'PENERIMAAN'):'IMPORT DATA EXCEL',
    '<div class="tf"><div class="info" style="margin-bottom:12px;display:flex;gap:12px;align-items:center"><span style="flex:1">'+(keys.length===1&&keys[0]==='PENERIMAAN'?'Isi template penerimaan, lalu upload. NO DOKUMEN yang sama di-update, bukan dobel.':keys.length===1&&keys[0]==='TRANSFER'?'Isi template transfer, lalu upload. Tanggal + KE (FT) + total qty + start/end flow yang sama = replace data lama, bukan dobel.':'Isi template, lalu upload. Bisa satu sheet saja. Data tanggal/shift/FT yang sama di-update, bukan dobel.')+'</span><button class="btn ghost sm" id="impTpl" type="button">⬇ Template</button></div>'+
    '<label class="drop" for="impF" style="min-height:90px">Klik untuk pilih file .xlsx</label><input type="file" id="impF" accept=".xlsx,.xls" class="hidden">'+
    '<div id="impSum" style="margin-top:10px"></div></div>',
    '<button class="btn ghost" data-close>Tutup</button><span class="sp"></span><button class="btn" id="impGo" disabled>Mulai import</button>');
  $('#modalRoot .modal').classList.add('m-sm');
  $('#impTpl').onclick=function(){fuImpTemplate(keys);};
  var jobs=[], skip=[], resume=[0,0];
  $('#impF').onchange=function(){ var f=this.files[0]; if(!f) return; var rd=new FileReader();
    rd.onload=function(e){ try{ var wb=XLSX.read(new Uint8Array(e.target.result),{type:'array'}); jobs=[]; skip=[];
      wb.SheetNames.forEach(function(sn){ var t=fuNormKey(sn); if(t==='PETUNJUK') return; if(!FU_IMP[t]||keys.indexOf(t)<0){ skip.push(sn); return; }
        var rows=XLSX.utils.sheet_to_json(wb.Sheets[sn],{defval:'',raw:true}).map(function(r){ var o={}; Object.keys(r).forEach(function(k){ var nk=fuNormKey(k); if(nk) o[nk]=r[k]; }); if('TANGGAL' in o) o.TANGGAL=fuDateKey(o.TANGGAL); ['JAM_START','JAM_STOP'].forEach(function(k){ if(k in o) o[k]=fuJam(o[k]); }); return o; })
          .filter(function(r){ return Object.keys(r).some(function(k){return r[k]!=='';}); });
        if(t==='LOKASI') rows=rows.reduce(function(a,r){ if(r.SHIFT===''||r.SHIFT===undefined){ a.push(Object.assign({},r,{SHIFT:1}),Object.assign({},r,{SHIFT:2})); } else a.push(r); return a; },[]);
        if(t==='PENERIMAAN') rows.forEach(function(r){ if(r.VISUAL==='') r.VISUAL='BERSIH'; });
        if(rows.length) jobs.push({t:t,l:FU_IMP[t].l+' · '+sn,rows:rows,done:0}); });
      resume=[0,0]; drawSum(); $('#impGo').disabled=!jobs.length; if(!jobs.length) toast('Tidak ada sheet '+keys.map(function(k){return k.replace('_',' ');}).join(' / ')+' di file ini',5000);
    }catch(err){toast('⚠ File tidak bisa dibaca: '+err.message,6000);} };
    rd.readAsArrayBuffer(f); };
  var drawSum=function(){ $('#impSum').innerHTML='<table class="dense"><thead><tr><th>Data</th><th>Baris</th><th>Progress</th></tr></thead><tbody>'+jobs.map(function(j){
    var dd=j.rows.map(function(r){return r.TANGGAL;}).filter(Boolean).sort(), bad=dd.filter(function(x){return !/^\d{4}-\d{2}-\d{2}$/.test(x);}).length;
    return '<tr><td><b>'+j.t.replace('_',' ')+'</b><br><small class="hint">'+esc(j.l)+(dd.length?' · '+(bad?'<span class="neg">'+bad+' tanggal tidak terbaca</span>':fdate(dd[0])+' – '+fdate(dd[dd.length-1])):'')+'</small></td><td class="r num">'+n0(j.rows.length)+'</td><td>'+(j.err?'<span class="neg">'+esc(j.err)+'</span>':Math.round(j.done/j.rows.length*100)+'%')+'</td></tr>';}).join('')+'</tbody></table>'+
    (skip.length?'<div class="hint u-mt6">Sheet diabaikan: '+skip.map(esc).join(', ')+'</div>':''); };
  $('#impGo').onclick=function(){ var b=this; b.disabled=true; var N=150;
    var sum={inserted:0,replaced:0,skipped:0,failed:0,multiMatch:0,warnings:[]};
    var next=function(ji,i){ if(ji>=jobs.length){ b.textContent='Selesai'; F.init=null;
        var ds=[]; jobs.forEach(function(j){ j.rows.forEach(function(r){ if(/^\d{4}-\d{2}-\d{2}$/.test(r.TANGGAL)) ds.push(r.TANGGAL); }); }); ds.sort();
        var tot=jobs.reduce(function(a,j){return a+j.rows.length;},0), hasTrf=jobs.some(function(j){return j.t==='TRANSFER';});
        var msg=hasTrf ? n0(sum.inserted)+' baru · '+n0(sum.replaced)+' replace · '+n0(sum.skipped)+' dilewati · '+n0(sum.failed)+' gagal' : n0(tot)+' baris tersimpan';
        $('#impSum').insertAdjacentHTML('beforeend','<div class="info" style="margin-top:10px">✓ '+msg+(ds.length?' · tanggal '+fdate(ds[0])+' s/d '+fdate(ds[ds.length-1]):'')+(sum.warnings.length?'<br><span style="color:var(--warn,#b45309)">'+sum.warnings.slice(0,5).map(esc).join('<br>')+(sum.warnings.length>5?'<br>…dan '+(sum.warnings.length-5)+' peringatan lagi':'')+'</span>':'')+'</div>');
        toast('Import selesai'); if(after) after(ds.length?[ds[0],ds[ds.length-1]]:null); return; }
      var j=jobs[ji]; if(i>=j.rows.length) return next(ji+1,0);
      run('apiFuelSave',S.token,j.t,j.rows.slice(i,i+N),j.t==='TRANSFER'?{upload:true}:undefined).then(function(res){ var sm=res&&res.summary; if(sm){ sum.inserted+=sm.inserted||0; sum.replaced+=sm.replaced||0; sum.skipped+=sm.skipped||0; sum.failed+=sm.failed||0; sum.multiMatch+=sm.multiMatch||0; sum.warnings=sum.warnings.concat(sm.warnings||[]); } j.done=Math.min(j.rows.length,i+N); drawSum(); next(ji,i+N); })
        .catch(function(e){ sum.failed+=Math.min(N,j.rows.length-i); j.err='Baris '+(i+2)+'–'+(i+N+1)+': '+(e.message||e)+' ('+n0(sum.inserted)+' baru · '+n0(sum.replaced)+' replace · '+n0(sum.failed)+' gagal)'; drawSum(); b.disabled=false; b.textContent='Lanjutkan import'; resume=[ji,i]; });
    };
    var st=resume; resume=[0,0]; if(jobs[st[0]]) delete jobs[st[0]].err; next(st[0],st[1]); };
}


/* Monitoring PO + BAST. Tanda dihitung server (bast.js): tiap penerimaan masuk paling banyak satu BAST, sisanya menunggu.
   siap = masih ada tanggal yang belum BA, ttd = semua sudah BA tapi ada file yang belum diupload, selesai = semua berfile. */
var MPO_ST={siap:['Ada yang belum BA','info'],ttd:['Tunggu TTD','warn'],selesai:['Selesai','ok'],kosong:['Belum ada penerimaan','mute']};
var MPO_BLN=['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
/** ['2026-12-03','2026-12-04','2026-12-08'] -> '3–4, 8 Des' */
function mpoTgl(l){
  var out=[],i=0; l=(l||[]).slice().sort();
  while(i<l.length){ var j=i; while(j+1<l.length&&l[j+1].slice(0,7)===l[i].slice(0,7)&&Number(l[j+1].slice(8))===Number(l[j].slice(8))+1) j++;
    var bln=MPO_BLN[Number(l[i].slice(5,7))-1], t=Number(l[i].slice(8))+(j>i?'–'+Number(l[j].slice(8)):''), z=out[out.length-1];
    if(z&&z.k===l[i].slice(0,7)) z.t.push(t); else out.push({k:l[i].slice(0,7),b:bln,t:[t]}); i=j+1; }
  return out.map(function(z){ return z.t.join(', ')+' '+z.b; }).join(', ');
}
function mpoAdmin(){ return !!S.user&&S.mode==='GENERAL'&&['ADMIN','SCM','GL'].indexOf(S.user.role)>=0; }
function pgMonitoringPo(){
  $('#page').innerHTML=pageH('Monitoring PO','','')+'<div id="mpoF"></div><div class="card"><div class="tbl-wrap" id="mpoTbl"><div class="empty">Memuat…</div></div></div>';
  Promise.all([run('apiMonitoringPo',S.token),fuInit().catch(function(){ return null; })]).then(function(res){
    if(S.page!=='fu-monpo') return; F.mpo=(res[0]&&res[0].rows)||[]; mpoDraw();
  }).catch(function(e){ if(S.page!=='fu-monpo') return; var el=$('#mpoTbl'); if(el){ el.innerHTML='<div class="empty">Gagal memuat Monitoring PO. '+(e&&e.message?esc(e.message):'')+' <button class="btn" id="mpoRetry">Coba lagi</button></div>'; var b=$('#mpoRetry'); if(b) b.onclick=pgMonitoringPo; } });
}
function mpoTanda(b){ if(!b) return '<span class="mu">Gagal dibaca</span>';
  var sudah=b.hari-b.sisa.length, s=MPO_ST[b.st];
  return chip(b.st==='siap'&&!sudah?'Belum BA':b.st==='siap'?sudah+' dari '+b.hari+' tgl sudah BA':s[0],s[1])+(b.st==='siap'&&b.ttd?' '+chip(b.ttd+' BA tunggu TTD','warn'):'')+(b.beda?' '+chip('Angka berubah','bad'):''); }
function mpoDraw(){
  var all=F.mpo||[], n={}; all.forEach(function(r){ if(r.b) n[r.b.st]=(n[r.b.st]||0)+1; });
  var f=MPO_ST[F.mpoSt]?F.mpoSt:'';
  var dasar=Math.max(0,all.length-(n.kosong||0));   // dasar Achiv = Total PO - PO Belum Terpakai (contoh Bibi: 25-10=15)
  var kartu=[['','Total PO',all.length],['siap','Belum Dibuat BA',n.siap||0],['ttd','Menunggu Approval BA',n.ttd||0],['selesai','BA Selesai',n.selesai||0],['kosong','PO Belum Terpakai',n.kosong||0]];
  $('#mpoF').innerHTML='<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:12px">'+kartu.map(function(x){
    var pct=dasar?Math.round((x[0]===''?n.selesai||0:x[2])/dasar*100):0, aktif=x[0]===f;   // Total PO: Achiv = BA Selesai/dasar, sisanya kurang
    var achiv=x[0]==='kosong'?'':'<span style="font-size:12px;font-weight:600;opacity:.75;text-align:right">Achiv. '+pct+'%'+(x[0]===''?'<br><small>kurang '+(100-pct)+'%</small>':'')+'</span>';   // PO Belum Terpakai: angka saja, tanpa Achiv
    return '<button type="button" data-mpo-st="'+x[0]+'" aria-pressed="'+aktif+'" title="Klik untuk filter" style="text-align:left;cursor:pointer;border:1px solid '+(aktif?'#123a6d':'#d7dee8')+';border-radius:12px;padding:12px 14px;background:'+(aktif?'#123a6d':'#fff')+';color:'+(aktif?'#fff':'#123a6d')+'">'+
      '<div style="font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;opacity:.85">'+x[1]+'</div>'+
      '<div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-top:6px"><span style="font-size:28px;font-weight:800;line-height:1">'+x[2]+'</span>'+achiv+'</div></button>'; }).join('')+'</div>';
  $('#mpoF').querySelectorAll('[data-mpo-st]').forEach(function(b){ b.onclick=function(){ F.mpoSt=b.dataset.mpoSt; mpoDraw(); }; });
  var el=$('#mpoTbl');
  el.innerHTML='<table class="dense"><thead><tr><th>No PO</th><th>Nama PO</th><th>BAST</th><th>Terima terakhir</th><th class="r">Total PO</th><th class="r">Total Penerimaan</th><th class="r">Outstanding</th><th>Vendor</th><th>Tanggal PO</th><th>Material</th><th class="r">%</th></tr></thead><tbody>'+
    (all.map(function(r,i){ if(f&&(!r.b||r.b.st!==f)) return ''; var q=fn(r.qty_po), b=r.b;
      var vk=String(r.supplier||'').trim().toUpperCase(), vf=BAST_SUPPLIER[vk]||'';
      return '<tr class="click" data-po="'+i+'"><td class="mono"><b>'+esc(r.no_po)+'</b></td><td>'+esc(r.nama_po||'-')+'</td><td class="nowrap">'+mpoTanda(b)+'</td>'+
        '<td class="nowrap">'+(b&&b.terakhir?fdate(b.terakhir):'-')+'</td><td class="r num">'+n0(q)+'</td><td class="r num">'+(b?n0(b.terima):'-')+'</td><td class="r num"><b>'+(b?n0(q-b.terima):'-')+'</b></td><td>'+(vf?esc(vf)+' <small class="hint">('+esc(vk)+')</small>':esc(r.supplier||'-'))+'</td><td class="nowrap">'+fdate(r.tanggal)+'</td><td>'+esc(r.material||'-')+'</td><td class="r num">'+(b&&q?Math.round(b.terima/q*100)+'%':'-')+'</td></tr>'; }).join('')
      ||'<tr><td colspan="11" class="empty">'+(all.length?'Tidak ada PO dengan tanda ini.':'Belum ada data. Upload Master PO format SAP di Upload Data.')+'</td></tr>')+'</tbody></table>';
  el.querySelectorAll('[data-po]').forEach(function(tr){ tr.onclick=function(){ mpoDetail(all[+tr.dataset.po]); }; });
}
function mpoBack(){ if(S.page==='fu-monpo') pgMonitoringPo(); }
function mpoDetail(r){
  modal('PO '+r.no_po,'<div id="mpoDet"><div class="empty">Memuat…</div></div>','<button class="btn ghost" data-close>Tutup</button><span class="sp"></span><span id="mpoAct"></span>');
  var md=$('#modalRoot .modal'); if(md) md.classList.add('m-lg');
  run('apiMonitoringPoDetail',S.token,r.no_po).then(function(d){ if($('#mpoDet')) mpoIsi(r,d||{}); }).catch(fail);
}
function mpoIsi(r,d){
  var det=d.rows||[], ba=d.ba||{}, bast=(d.bast||[]).slice().sort(function(a,b){ return a.dari<b.dari?-1:a.dari>b.dari?1:0; }), adm=mpoAdmin(), no={}, pilih={}, buka={}, box=$('#mpoDet');
  bast.forEach(function(x,i){ no[x.id]=i; });
  var hari=[], per={}; det.forEach(function(x){ if(!per[x.tanggal]){ per[x.tanggal]=[]; hari.push(x.tanggal); } per[x.tanggal].push(x); });
  var qty=function(l){ return l.reduce(function(a,x){ return a+fn(x.flow_akhir)-fn(x.flow_awal); },0); }, bebas=function(l){ return l.filter(function(x){ return !ba[x.id]; }); };
  var doQty=function(l){ return l.reduce(function(a,x){ return a+fn(x.kapasitas); },0); };
  var flowTxt=function(x,v){ return String(x.storage||'').trim().toUpperCase()==='FS10'||v==null?'—':n0(v); };   // FS10: nomor flow disembunyikan, qty tetap tampil
  var tandaBa=function(id){ var i=no[id], x=bast[i]; return x?chip('BA '+(i+1)+(x.feedback?'':' · tunggu TTD'),x.feedback?'ok':'warn'):chip('Belum BA','mute'); };
  var cek=function(k,ids){ var n=ids.filter(function(id){ return pilih[id]; }).length; return adm&&ids.length?'<input type="checkbox" data-pil="'+esc(k)+'" aria-label="Pilih untuk BA"'+(n===ids.length?' checked':'')+(n&&n<ids.length?' data-sebagian="1"':'')+'>':''; };
  var id=function(x){ return x.id; }, q=fn(r.qty_po);
  var gambar=function(){
    box.innerHTML=(bast.length?'<div class="tbl-wrap" style="margin-bottom:14px"><table class="dense"><thead><tr><th>BA</th><th>Periode</th><th>Kapal</th><th class="r">Diterima</th><th>Status</th><th>Aksi</th></tr></thead><tbody>'+bast.map(function(x,i){
        return '<tr><td><b>BA '+(i+1)+'</b></td><td class="nowrap">'+mpoTgl([x.dari])+(x.sampai!==x.dari?' – '+mpoTgl([x.sampai]):'')+'</td><td>'+esc(x.kapal||'-')+'</td><td class="r num">'+(x.terima==null?'-':n0(x.terima))+'</td><td class="nowrap">'+(x.feedback?chip('Selesai','ok'):chip('Tunggu TTD','warn'))+(x.beda?' '+chip('Angka berubah','bad'):'')+'</td><td class="nowrap">'+
          (x.feedback?'<button type="button" class="btn ghost sm" data-md-open="'+i+'">Lihat</button> ':'')+(adm?'<label class="btn sm'+(x.feedback?' ghost':'')+'">'+(x.feedback?'Ganti file':'Upload')+'<input type="file" class="hidden" data-md-up="'+i+'" accept=".pdf,image/*"></label> ':'')+
          '<button type="button" class="btn ghost sm" data-md-print="'+i+'">Print</button>'+(adm?' <button type="button" class="btn ghost sm" data-md-edit="'+i+'">Edit</button> <button type="button" class="btn ghost sm danger" data-md-del="'+i+'">Hapus</button>':'')+'</td></tr>'; }).join('')+'</tbody></table></div>':'')+
      (bast.some(function(x){ return x.beda; })?'<p>Angka berubah: data penerimaannya diedit setelah BA dibuat. Cek dulu sebelum dipakai.</p>':'')+
      '<div class="tbl-wrap"><table class="dense"><thead><tr>'+(adm?'<th>Pilih</th>':'')+'<th>Tanggal / Truk</th><th>DO</th><th class="r">Flow Awal</th><th class="r">Flow Akhir</th><th class="r">Qty DO</th><th class="r">Qty Flow</th><th class="r">Deviasi</th><th>BA</th><th></th></tr></thead><tbody>'+
      (hari.map(function(h){ var l=per[h], f=bebas(l), set={}; l.forEach(function(x){ set[ba[x.id]||'']=1; });
        return '<tr>'+(adm?'<td class="c">'+cek(h,f.map(id))+'</td>':'')+'<td class="nowrap"><b>'+fdate(h)+'</b> <span class="mu">· '+l.length+' truk</span></td><td class="mu">-</td><td class="r num mu">-</td><td class="r num mu">-</td><td class="r num">'+n0(Math.round(doQty(l)))+'</td><td class="r num"><b>'+n0(Math.round(qty(l)))+'</b></td><td class="r num"><b>'+n0(Math.round(qty(l)-doQty(l)))+'</b></td><td class="nowrap">'+Object.keys(set).map(tandaBa).join(' ')+'</td><td class="r"><button type="button" class="btn ghost sm" data-buka="'+h+'" aria-expanded="'+!!buka[h]+'">'+(buka[h]?'Tutup rincian':'Rincian truk')+'</button></td></tr>'+
          (buka[h]?l.map(function(x){ return '<tr class="mu">'+(adm?'<td class="c">'+cek('#'+x.id,ba[x.id]?[]:[x.id])+'</td>':'')+'<td class="nowrap">Shift '+esc(x.shift)+' · '+esc(x.no_lambung||x.transportir||'-')+'</td><td class="mono nowrap">'+esc(x.no_dokumen||'-')+'</td><td class="r num">'+flowTxt(x,x.flow_awal)+'</td><td class="r num"><b>'+flowTxt(x,x.flow_akhir)+'</b></td><td class="r num">'+n0(fn(x.kapasitas))+'</td><td class="r num">'+n0(fn(x.flow_akhir)-fn(x.flow_awal))+'</td><td class="r num">'+n0(fn(x.flow_akhir)-fn(x.flow_awal)-fn(x.kapasitas))+'</td><td>'+tandaBa(ba[x.id])+'</td><td></td></tr>'; }).join(''):''); }).join('')
        ||'<tr><td colspan="'+(adm?10:9)+'" class="empty">Belum ada penerimaan memakai PO ini.</td></tr>')+'</tbody></table></div>'+
      '';   // ringkasan di bawah tabel detail dihapus (Bibi), tabel detail tetap
    box.querySelectorAll('[data-sebagian]').forEach(function(c){ c.indeterminate=true; });
    box.querySelectorAll('[data-pil]').forEach(function(c){ c.onchange=function(){ var k=c.dataset.pil; (k[0]==='#'?[k.slice(1)]:bebas(per[k]).map(id)).forEach(function(z){ if(c.checked) pilih[z]=1; else delete pilih[z]; }); gambar(); }; });
    box.querySelectorAll('[data-buka]').forEach(function(b){ b.onclick=function(){ buka[b.dataset.buka]=!buka[b.dataset.buka]; gambar(); }; });
    var each=function(k,ev,g){ box.querySelectorAll('[data-md-'+k+']').forEach(function(n){ n[ev]=function(){ g(bast[+n.getAttribute('data-md-'+k)],n); }; }); };
    each('print','onclick',function(x){ bastPrint(x); }); each('open','onclick',bastOpenFeedback); each('edit','onclick',function(x){ bastForm(x,{noPo:x.noPo,after:lagi}); });
    each('up','onchange',function(x,n){ if(n.files[0]) bastUpload(x,n.files[0],lagi); });
    each('del','onclick',function(x){ confirmBox('Hapus BA','Hapus BA '+(no[x.id]+1)+' PO '+x.noPo+'? Tanggalnya kembali jadi belum BA'+(x.feedback?' dan file-nya ikut terhapus':'')+'.',function(){ run('apiBastHapus',S.token,x.id).then(function(){ toast('BA dihapus'); lagi(); }).catch(fail); }); });
    var l=det.filter(function(x){ return pilih[x.id]; }), act=$('#mpoAct'); if(!act) return;
    act.innerHTML=!adm||!det.some(function(x){ return !ba[x.id]; })?'':!l.length?'<span class="mu">Centang tanggal yang mau dibuatkan BA</span>':
      '<span style="margin-right:10px">'+mpoTgl(l.map(function(x){ return x.tanggal; }).filter(function(v,i,a){ return a.indexOf(v)===i; }))+' · <b>'+n0(Math.round(qty(l)))+' L</b></span><button type="button" class="btn ghost" id="mpoJadi">Tandai sudah BA</button> <button type="button" class="btn" id="mpoBuat">Print BA</button>';
    if(!l.length||!$('#mpoBuat')) return;
    var o={noPo:r.no_po,recv:l.map(id),dari:l[0].tanggal,sampai:l[l.length-1].tanggal,liter:qty(l),kirim:l.reduce(function(a,x){ return a+fn(x.kapasitas); },0),after:lagi};
    $('#mpoBuat').onclick=function(){ bastForm(null,o); }; $('#mpoJadi').onclick=function(){ mpoJadi(o); };
  };
  var lagi=function(){ if(S.page!=='fu-monpo') return; pgMonitoringPo(); mpoDetail(r); };
  gambar();
}
/** BA yang sudah jadi di luar web: ditandai, file boleh sekalian atau menyusul. */
function mpoJadi(o){
  modal('TANDAI SUDAH BA · PO '+o.noPo,'<div class="tf"><p>Total di web untuk tanggal yang dipilih: dikirim <b>'+n0(Math.round(o.kirim))+'</b> L, diterima <b>'+n0(Math.round(o.liter))+'</b> L. Cocokkan dengan total di BA.</p>'+
    fldH('mjK','Nama kapal','',{ph:'contoh: KING OCEAN'})+'<div class="field"><label for="mjF">File BA yang sudah TTD (boleh nyusul, PDF/foto maks 6 MB)</label><input id="mjF" type="file" accept=".pdf,image/*"></div></div>',
    '<button class="btn ghost" data-close>Batal</button><span class="sp"></span><button class="btn" id="mjOk">Simpan</button>');
  $('#mjOk').onclick=function(){ var f=$('#mjF').files[0], x={id:'bast-'+Date.now(),dibuat:fuToday(),noPo:o.noPo,dari:o.dari,sampai:o.sampai,recv:o.recv,kapal:$('#mjK').value.trim()};
    if(f) return bastUpload(x,f,o.after);
    run('apiBastSimpan',S.token,x).then(function(){ toast('Ditandai sudah BA. File-nya bisa diupload nanti.'); o.after(); }).catch(fail); };
}
function pgPresisiRecv(){
  var r0=F.prRng||[fuMonth()+'-01',fuToday()];
  $('#page').innerHTML=pageH('Presisi Penerimaan','','')+
    uiFilter({aria:'Filter presisi penerimaan',cls:'rp-fb',fields:[
      uiFld('By Tanggal dari','<input type="date" id="prA" value="'+r0[0]+'">'),
      uiFld('Sampai','<input type="date" id="prB" value="'+r0[1]+'">'),
      uiFld('By Vendor','<select id="prV"><option value="">Semua Vendor</option><option>PPN</option><option>SADP</option><option>PPI</option></select>'),
      uiFld('By Qty','<select id="prQ"><option value="tgl">Tanggal terbaru</option><option value="besar">Qty terbesar</option><option value="kecil">Qty terkecil</option><option value="selisih">Selisih terbesar</option></select>')],
      meta:'Rentang '+sdate(r0[0])+' – '+sdate(r0[1])})+
    '<div class="card"><div class="tbl-wrap" id="prTbl"><div class="empty">Memuat…</div></div></div>';
  $('#prV').value=F.prVendor||''; $('#prQ').value=F.prQty||'tgl';
  var ch=function(){var a=$('#prA').value,b=$('#prB').value||a; if(!a) return; if(b<a)b=a; F.prRng=[a,b]; pgPresisiRecv();};
  $('#prA').onchange=ch; $('#prB').onchange=ch;
  $('#prV').onchange=function(){F.prVendor=this.value; draw();};
  $('#prQ').onchange=function(){F.prQty=this.value; draw();};
  var groups=[], prErr='';
  var draw=function(){
    var rows=groups.filter(function(g){return !F.prVendor||g.vendor===F.prVendor;}).slice();
    if(F.prQty==='besar') rows.sort(function(a,b){return Math.max(b.sap,b.web)-Math.max(a.sap,a.web);});
    else if(F.prQty==='kecil') rows.sort(function(a,b){return Math.max(a.sap,a.web)-Math.max(b.sap,b.web);});
    else if(F.prQty==='selisih') rows.sort(function(a,b){return Math.abs(b.sap-b.web)-Math.abs(a.sap-a.web);});
    else rows.sort(function(a,b){return String(b.tanggal).localeCompare(String(a.tanggal))||String(a.po).localeCompare(String(b.po));});
    var chip=function(st){ return '<span class="chip '+(st==='Cocok'?'ok':st==='Belum GR'?'warn':'bad')+'">'+(st==='Cocok'?'✓ ':'')+st+'</span>'; };
    var tWeb=0;
    $('#prTbl').innerHTML=sapErrHtml('Data SAP / Monitoring PO gagal dimuat',prErr)+'<table class="dense pr-tbl"><thead><tr><th>Tanggal</th><th>Nama PO</th><th>Vendor</th><th class="r">Qty Flow</th><th>Status</th><th class="c">Detail</th></tr></thead><tbody>'+
      (rows.map(function(g,i){ tWeb+=g.web; var vf=BAST_SUPPLIER[g.vendor]||'';
        return '<tr><td class="pr-tgl">'+fdate(g.tanggal)+'</td><td><b>'+esc(g.nama||g.po||'-')+'</b>'+(g.nama&&g.po?'<br><small class="hint mono">'+esc(g.po)+'</small>':'')+'</td><td>'+(vf?esc(vf)+' <small class="hint">('+esc(g.vendor)+')</small>':esc(g.vendor||'-'))+'</td><td class="r num"><b>'+((g.flows||[]).length?n0(g.web):'-')+'</b></td><td>'+chip(g.status)+'</td><td class="c"><button class="btn ghost sm" data-pr="'+i+'">Lihat</button></td></tr>'; }).join('')
        ||'<tr><td colspan="6" class="empty">Belum ada data pada rentang ini.</td></tr>')+
      '</tbody><tfoot><tr><td colspan="3"><b>TOTAL ('+rows.length+' grup)</b></td><td class="r num"><b>'+n0(tWeb)+'</b></td><td colspan="2"></td></tr></tfoot></table>';
    $('#prTbl').querySelectorAll('[data-pr]').forEach(function(b){ b.onclick=function(){ var g=rows[+b.dataset.pr];
      var rit=(g.flows||[]).slice().sort(function(a,b2){return String(a.jam).localeCompare(String(b2.jam));});
      var h='<div class="pr-sum"><span>Tanggal <b>'+fdate(g.tanggal)+'</b></span><span>Qty Flow <b>'+n0(g.web)+' L</b></span><span>Qty SAP <b>'+n0(g.sap)+' L</b></span><span>'+chip(g.status)+'</span></div>'+
      '<div class="tbl-wrap"><table class="dense pr-rit"><thead><tr><th>Ritase</th><th>Jalur</th><th>Jam</th><th class="r">Flow Awal</th><th class="r">Flow Akhir</th><th class="r">Qty Flow</th></tr></thead><tbody>'+
      (rit.map(function(x,i){ var fs10=String(x.storage||'').trim().toUpperCase()==='FS10';
        return '<tr><td><b>Ritase '+(i+1)+'</b></td><td><span class="pr-jl">'+esc(x.jalur?jalurN(x.jalur):'Tanpa jalur')+'</span></td><td class="mono">'+esc(x.jam||'-')+'</td><td class="r num">'+(fs10||x.awal===''||x.awal==null?'—':n0(x.awal))+'</td><td class="r num"><b>'+(fs10||x.akhir===''||x.akhir==null?'—':n0(x.akhir))+'</b></td><td class="r num">'+n0(x.qty)+' L</td></tr>'; }).join('')
        ||'<tr><td colspan="6" class="empty">Belum ada ritase / flow.</td></tr>')+
      '</tbody><tfoot><tr><td colspan="5"><b>Total Qty Flow</b></td><td class="r num"><b>'+n0(g.web)+' L</b></td></tr></tfoot></table></div>';
      if(g.aktif.length||g.hist.length){
        var tbl=function(list){ return '<table class="dense"><thead><tr><th>No Material Document</th><th>Tanggal GR</th><th>Storage</th><th class="r">Qty</th><th class="r">Amount in LC</th><th>Status</th></tr></thead><tbody>'+
          list.map(function(x){ return '<tr><td class="mono"><b>'+esc(x[0].md)+'</b></td><td>'+fdate(x[0].tanggal)+'</td><td>'+esc(x[0].storage||'-')+'</td><td class="r num">'+n0(x[0].qty)+'</td><td class="r num">'+rpTxt(x[0].amount)+'</td><td>'+x[1]+'</td></tr>'; }).join('')+'</tbody></table>'; };
        h+='<h3 class="pr-h3">GR SAP</h3><div class="tbl-wrap">'+(g.aktif.length?tbl(g.aktif.map(function(x){return [x,'GR'];})):'<div class="empty">Belum GR</div>')+'</div>';
        if(g.hist.length){ var hr=[]; g.hist.forEach(function(pr){ if(pr[0]) hr.push([pr[0],'GR awal']); hr.push([pr[1],'Cancel']); });
          h+='<h3 class="pr-h3">History cancel</h3><div class="tbl-wrap">'+tbl(hr)+'</div>'; }
      }
      modal('Detail · '+esc(g.nama||g.po||'-'),h,'<button class="btn ghost" data-close>Tutup</button>'); }; });
  };
  Promise.all([runC('apiFuelList',S.token,'PENERIMAAN',r0[0],r0[1]),
    runC('apiGrSapList',S.token,r0[0],r0[1]).catch(function(e){return {rows:[],_err:(e&&e.message)||String(e)};}),
    runC('apiMonitoringPo',S.token).catch(function(e){return {rows:[],_err:(e&&e.message)||String(e)};})]).then(function(x){
    if(S.page!=='fu-presisi-recv') return;
    prErr=[x[1]&&x[1]._err?'GR SAP: '+x[1]._err:'',x[2]&&x[2]._err?'Monitoring PO: '+x[2]._err:''].filter(Boolean).join(' · ');
    var poVendor={}, poNama={}; ((x[2]&&x[2].rows)||[]).forEach(function(r){ var k=String(r.no_po||'').trim(); poVendor[k]=poSupplierCode(r.supplier,r.material); if(r.nama_po) poNama[k]=r.nama_po; });
    (F.init&&F.init.po||[]).forEach(function(r){ var po=String(r[0]||'').trim(); if(po&&!poVendor[po]) poVendor[po]=poSupplierCode(r[1],r[2]); if(po&&!poNama[po]&&r[2]) poNama[po]=r[2]; });   // F.init.po = baris [no_po, supplier, keterangan]
    var m={}, get=function(tgl,po){ var k=String(tgl||'').slice(0,10)+'|'+String(po||'').trim();
      return m[k]=m[k]||{tanggal:String(tgl||'').slice(0,10),po:String(po||'').trim(),nama:poNama[String(po||'').trim()]||'',vendor:'',sap:0,web:0,aktif:[],hist:[],flows:[]}; };
    (x[0]||[]).forEach(function(r){ var g=get(r.TANGGAL,r.NO_PO);
      var q=r.QTY_FLOW!==''&&r.QTY_FLOW!=null?fn(r.QTY_FLOW):fn(r.END_FLOW)-fn(r.START_FLOW);
      g.web+=q; g.flows.push({awal:r.START_FLOW,akhir:r.END_FLOW,jam:String(r.JAM_START||''),jalur:r.JALUR||'',storage:r.STORAGE||'',qty:q});
      if(!g.vendor) g.vendor=poSupplierCode(r.TRANSPORTIR,'')||poVendor[g.po]||''; });
    Object.keys(m).forEach(function(k){ m[k].flows.sort(function(a,b){return String(a.jalur).localeCompare(String(b.jalur))||a.jam.localeCompare(b.jam);}); });
    var gr=((x[1]&&x[1].rows)||[]).slice().sort(function(a,b){return String(a.md).localeCompare(String(b.md));});
    gr.forEach(function(g0){ var g=get(g0.tanggal,g0.no_po); if(!g.vendor) g.vendor=poVendor[g.po]||'';
      if(fn(g0.qty)<0){ var idx=-1; for(var i=0;i<g.aktif.length;i++) if(Math.round(Math.abs(fn(g.aktif[i].qty)))===Math.round(Math.abs(fn(g0.qty)))){ idx=i; break; }
        var awal=idx>=0?g.aktif.splice(idx,1)[0]:null; g.hist.push([awal,g0]); }
      else g.aktif.push(g0); });
    groups=Object.keys(m).map(function(k){ var g=m[k];
      g.sap=g.aktif.reduce(function(a,x){return a+fn(x.qty);},0);
      var sap=Math.round(g.sap), web=Math.round(g.web);
      g.status=sap===web?'Cocok':(web>0&&sap===0?'Belum GR':(sap>0&&web===0?'GR, belum input web':(sap<web?'GR sebagian':'Selisih')));
      return g; });
    draw();
  }).catch(fail);
}

function pgFMasterAdm(){ if(!S.user||S.user.role!=='ADMIN'){ $('#page').innerHTML=pageH('Stock awal','','')+'<div class="empty">Khusus admin.</div>'; return; } pgFMaster(); }
function pgFMaster(){
  $('#page').innerHTML=pageH('Stock awal','Stock pembuka per storage, daftar FT / FS, dan master PO ke supplier','')+
    '<div class="card"><h3><span>Stock awal</span><span class="tools"><select id="saS">'+opt(stoList().map(function(s){return s.kode;}))+'</select><input type="date" id="saD" value="'+fuToday()+'"><input id="saSo" class="gi" placeholder="sounding" inputmode="decimal"><input id="saQ" class="gi" placeholder="qty liter" inputmode="decimal"><input id="saK" class="gi w-l" placeholder="keterangan"><button class="btn sm" id="saAdd">Simpan</button></span></h3><div class="tbl-wrap u-h320" id="saTbl"><div class="empty">Memuat…</div></div></div>'+
    '<div class="up-grid"><div class="card u-m0"><h3><span>Daftar FT / FS</span><span class="tools"><input id="stK" class="gi" placeholder="kode"><select id="stJ">'+opt(['FT','FS10','MAINTANK'])+'</select><button class="btn sm" id="stAdd">Tambah</button></span></h3><div class="tbl-wrap u-h420" id="stTbl"></div></div>'+
    '<div class="card u-m0"><h3><span>Master PO → Supplier</span><span class="tools"><input id="poN" class="gi w-l" placeholder="No. PO"><select id="poS">'+opt(F.init.suppliers)+'</select><input id="poT" class="gi w-l" placeholder="Text Solar, mis. SOLAR B50 (PPN)"><button class="btn sm" id="poAdd">Simpan</button></span></h3><div class="tbl-wrap u-h420" id="poTbl"></div></div></div>';
  var loadSA=function(){runC('apiFuelList',S.token,'STOCK_AWAL','','').then(function(rows){ F.saRows=rows;
    $('#saTbl').innerHTML='<table class="dense"><thead><tr><th>Storage</th><th>Tanggal mulai</th><th>Sounding</th><th>Qty</th><th>Keterangan</th><th>Input oleh</th><th></th></tr></thead><tbody>'+(rows.map(function(r,i){return '<tr><td><b>'+esc(r.STORAGE)+'</b></td><td>'+fdate(r.TANGGAL)+'</td><td class="r num">'+fn0(r.SOUNDING)+'</td><td class="r num">'+n0(r.QTY)+'</td><td>'+esc(r.KETERANGAN)+'</td><td>'+esc(r.UPDATED_BY||r.CREATED_BY)+'</td><td class="c"><button class="btn ghost sm" data-e="'+i+'">Edit</button> <button class="btn ghost sm" data-d="'+i+'">Hapus</button></td></tr>';}).join('')||'<tr><td colspan="7" class="empty">Belum ada stock awal.</td></tr>')+'</tbody></table>';
    $('#saTbl').querySelectorAll('[data-d]').forEach(function(b){b.onclick=delBtn('STOCK_AWAL',F.saRows[+b.dataset.d].ID,loadSA);});
    $('#saTbl').querySelectorAll('[data-e]').forEach(function(b){b.onclick=function(){ var r=F.saRows[+b.dataset.e]; F.saEdit=r.ID;
      $('#saS').value=r.STORAGE; $('#saD').value=r.TANGGAL; $('#saSo').value=fv(r.SOUNDING); $('#saQ').value=fv(r.QTY); $('#saK').value=r.KETERANGAN||''; $('#saAdd').textContent='Update';
      window.scrollTo({top:0,behavior:'smooth'}); $('#saQ').focus(); };}); }).catch(fail);};
  $('#saAdd').onclick=function(){ var eid=F.saEdit||''; F.saEdit=null; $('#saAdd').textContent='Simpan'; run('apiFuelSave',S.token,'STOCK_AWAL',{ID:eid,STORAGE:$('#saS').value,TANGGAL:$('#saD').value,SOUNDING:$('#saSo').value,QTY:$('#saQ').value,KETERANGAN:$('#saK').value})
    .then(function(){toast('Stock awal '+$('#saS').value+' tersimpan'); $('#saSo').value='';$('#saQ').value='';$('#saK').value=''; loadSA();}).catch(function(e){toast('⚠ '+e.message,5000);}); };
  var drawSt=function(){ var rows=stoList();
    $('#stTbl').innerHTML='<table class="dense"><thead><tr><th>Kode</th><th>Jenis</th><th>Keterangan</th><th>Aktif</th></tr></thead><tbody>'+rows.map(function(s,i){return '<tr'+(s.aktif?'':' class="off"')+'><td><b>'+esc(s.kode)+'</b></td><td>'+esc(s.jenis)+'</td><td>'+esc(s.ket)+'</td><td class="c"><button class="btn ghost sm" data-t="'+i+'">'+(s.aktif?'Aktif ✓':'Non-aktif')+'</button></td></tr>';}).join('')+'</tbody></table>';
    $('#stTbl').querySelectorAll('[data-t]').forEach(function(b){b.onclick=function(){var s=rows[+b.dataset.t];
      run('apiFuelSave',S.token,'STORAGE',{ID:s.id,KODE:s.kode,JENIS:s.jenis,KETERANGAN:s.ket,AKTIF:s.aktif?'TIDAK':'YA',URUT:s.urut}).then(function(){F.init=null;return fuInit();}).then(function(){toast(s.kode+(s.aktif?' di-nonaktifkan':' diaktifkan'));drawSt();}).catch(fail);};}); };
  $('#stAdd').onclick=function(){var k=$('#stK').value.trim(); if(!k){toast('Isi kode dulu');return;}
    run('apiFuelSave',S.token,'STORAGE',{KODE:k,JENIS:$('#stJ').value,KETERANGAN:$('#stJ').value==='FT'?'Fuel Truck':'',AKTIF:'YA',URUT:100+stoList().length}).then(function(){F.init=null;return fuInit();}).then(function(){toast(k+' ditambahkan');$('#stK').value='';drawSt();}).catch(fail);};
  var drawPo=function(){ var po=F.init.po;
    $('#poTbl').innerHTML='<table class="dense"><thead><tr><th>No. PO</th><th>Supplier</th><th>Text Solar</th></tr></thead><tbody>'+(po.map(function(x,i){return '<tr data-po="'+i+'" title="Klik untuk edit manual"><td class="mono">'+esc(x[0])+'</td><td>'+esc(x[1])+'</td><td>'+esc(x[2]||'')+'</td></tr>';}).join('')||'<tr><td colspan="3" class="empty">Belum ada PO</td></tr>')+'</tbody></table>';
    $('#poTbl').querySelectorAll('[data-po]').forEach(function(tr){ tr.onclick=function(){ var x=po[+tr.dataset.po]; $('#poN').value=x[0]; if(x[1]) $('#poS').value=x[1]; $('#poT').value=x[2]||''; $('#poN').focus(); }; }); };
  $('#poAdd').onclick=function(){var n=$('#poN').value.trim(); if(!n){toast('Isi No. PO');return;}
    var rec={NO_PO:n,SUPPLIER:$('#poS').value}; var ts=$('#poT').value.trim(); if(ts) rec.KETERANGAN=ts;
    run('apiFuelSave',S.token,'PO',rec).then(function(){F.init=null;return fuInit();}).then(function(){toast('PO '+n+' tersimpan');$('#poN').value='';$('#poT').value='';drawPo();}).catch(fail);};
  loadSA(); drawSt(); drawPo();
}
function pgPresisiTrf(){
  var r0=F.ptRng||[fuMonth()+'-01',fuToday()];
  $('#page').innerHTML=pageH('Presisi Transfer Stock','','')+
    uiFilter({aria:'Filter presisi transfer',cls:'rp-fb',fields:[
      uiFld('Dari','<input type="date" id="ptA" value="'+r0[0]+'">'),
      uiFld('Sampai','<input type="date" id="ptB" value="'+r0[1]+'">')],
      meta:'Rentang '+sdate(r0[0])+' – '+sdate(r0[1])})+
    '<div class="card"><div class="tbl-wrap" id="ptTbl"><div class="empty">Memuat…</div></div></div>';
  var ch=function(){var a=$('#ptA').value,b=$('#ptB').value||a; if(!a) return; if(b<a)b=a; F.ptRng=[a,b]; pgPresisiTrf();};
  $('#ptA').onchange=ch; $('#ptB').onchange=ch;
  Promise.all([runC('apiFuelList',S.token,'TRANSFER',r0[0],r0[1]),
    runC('apiTrfSapList',S.token,r0[0],r0[1]).catch(function(e){return {rows:[],_err:(e&&e.message)||String(e)};})]).then(function(x){
    if(S.page!=='fu-presisi-trf') return;
    var ptErr=(x[1]&&x[1]._err)||'';
    var web=x[0]||[], sap=trfSapIndex((x[1]&&x[1].rows)||[]);
    var aktif=[]; Object.keys(sap.idx).forEach(function(k){ sap.idx[k].aktif.forEach(function(p){ aktif.push(p); }); });
    var dates=[], d=new Date(r0[0]+'T00:00:00Z'), end=new Date(r0[1]+'T00:00:00Z');
    var totalHari=Math.round((end-d)/86400000)+1;
    while(d<=end&&dates.length<92){ dates.push(d.toISOString().slice(0,10)); d.setUTCDate(d.getUTCDate()+1); }
    var ptWarn=totalHari>92?'<div class="note" style="background:#fffbeb;border:1px solid #fde68a;color:#92400e;border-radius:10px;padding:10px 12px;margin-bottom:10px"><b>Rentang '+totalHari+' hari:</b> tabel hanya menampilkan 92 hari pertama ('+sdate(dates[0])+' – '+sdate(dates[dates.length-1])+'). Persempit rentang untuk melihat hari berikutnya.</div>':'';
    var mt=['FS11','FS12','FS13','FS14','FS15'].filter(function(c){return mtCodes().indexOf(c)>=0;});
    if(!mt.length) mt=mtCodes();
    var seen={}, ft=[];
    ftCodes(true).forEach(function(c){ if(mt.indexOf(c)<0&&!seen[c]){seen[c]=1;ft.push(c);} });
    web.forEach(function(r){ [r.DARI,r.KE].forEach(function(c){ c=upCode(c); if(c&&mt.indexOf(c)<0&&!seen[c]){seen[c]=1;ft.push(c);} }); });
    aktif.forEach(function(p){ [p.dari,p.ke].forEach(function(c){ c=upCode(c); if(c&&mt.indexOf(c)<0&&!seen[c]){seen[c]=1;ft.push(c);} }); });
    ft.sort(function(a,b){return String(a).localeCompare(String(b),'id',{numeric:true});});
    var codes=mt.concat(ft);
    var cell={}, get=function(code,tgl,dir){ var k=code+'|'+tgl+'|'+dir;
      return cell[k]=cell[k]||{code:code,tanggal:tgl,dir:dir,web:0,sap:0,webRows:[],sapRows:[]}; };
    web.forEach(function(r){ var q=trfQty(r);
      var a=get(upCode(r.DARI),String(r.TANGGAL).slice(0,10),'OUT'); a.web+=q; a.webRows.push(r);
      var b=get(upCode(r.KE),String(r.TANGGAL).slice(0,10),'IN'); b.web+=q; b.webRows.push(r); });
    aktif.forEach(function(p){ var a=get(upCode(p.dari),p.tanggal,'OUT'); a.sap+=p.qty; a.sapRows.push(p);
      var b=get(upCode(p.ke),p.tanggal,'IN'); b.sap+=p.qty; b.sapRows.push(p); });
    F.ptCells=cell;
    var head='<tr><th rowspan="2" style="position:sticky;left:0;background:var(--card,#fff);z-index:2">KODE</th>'+
      dates.map(function(t){return '<th colspan="2" class="c">'+sdate(t)+'</th>';}).join('')+'</tr><tr>'+
      dates.map(function(){return '<th class="r">IN</th><th class="r">OUT</th>';}).join('')+'</tr>';
    var body=codes.map(function(code){
      return '<tr><td style="position:sticky;left:0;background:var(--card,#fff);font-weight:700">'+esc(code)+'</td>'+
        dates.map(function(t){ return ['IN','OUT'].map(function(dir){
          var c=cell[code+'|'+t+'|'+dir];
          if(!c||(!Math.round(c.web)&&!Math.round(c.sap))) return '<td class="r num"><span class="mu">-</span></td>';
          var ok=Math.round(c.web)===Math.round(c.sap);
          return '<td class="r num" data-pt="'+esc(code+'|'+t+'|'+dir)+'" title="Klik detail" style="cursor:pointer;font-weight:700;color:'+(ok?'#15803d':'#9f1239')+';background:'+(ok?'rgba(21,128,61,.10)':'#ffe4e6')+'">'+n0(c.web)+(ok?' ✓':'')+'</td>';
        }).join(''); }).join('')+'</tr>';
    }).join('');
    $('#ptTbl').innerHTML=sapErrHtml('Data Transfer SAP gagal dimuat',ptErr)+ptWarn+'<table class="dense"><thead>'+head+'</thead><tbody>'+body+'</tbody></table>';
    $('#ptTbl').querySelectorAll('td[data-pt]').forEach(function(td){ td.onclick=function(){
      var c=F.ptCells[td.dataset.pt]; if(!c) return;
      var ok=Math.round(c.web)===Math.round(c.sap);
      var wq=function(r){ return trfQty(r); };
      var wLeft=c.webRows.map(function(r){return {r:r,q:wq(r),dari:upCode(r.DARI),ke:upCode(r.KE)};});
      var sLeft=c.sapRows.map(function(p){return {p:p,q:fn(p.qty),dari:upCode(p.dari),ke:upCode(p.ke)};});
      var cocok=[];
      wLeft=wLeft.filter(function(w){ var i=-1;
        for(var j=0;j<sLeft.length;j++) if(sLeft[j].dari===w.dari&&sLeft[j].ke===w.ke&&Math.round(sLeft[j].q)===Math.round(w.q)){ i=j; break; }
        if(i>=0){ cocok.push([w,sLeft.splice(i,1)[0]]); return false; } return true; });
      var bedaQty=[];
      wLeft=wLeft.filter(function(w){ var i=-1;
        for(var j=0;j<sLeft.length;j++) if(sLeft[j].dari===w.dari&&sLeft[j].ke===w.ke){ i=j; break; }
        if(i>=0){ bedaQty.push([w,sLeft.splice(i,1)[0]]); return false; } return true; });
      var belumWeb=sLeft, kelebihanWeb=wLeft;
      var sum=function(a,f){return a.reduce(function(t,x){return t+f(x);},0);};
      var tBelum=sum(belumWeb,function(x){return x.q;}), tLebih=sum(kelebihanWeb,function(x){return x.q;});
      var tBeda=sum(bedaQty,function(x){return x[0].q-x[1].q;});
      var h='<div style="font-size:14px;margin-bottom:10px"><b style="color:'+(ok?'#15803d':'#9f1239')+'">'+(ok?'✓':'✕ Tidak sesuai SAP')+'</b>'+
        ' · Total web <b>'+n0(c.web)+'</b> · Total SAP <b>'+n0(c.sap)+'</b> · Selisih <b>'+n0(c.web-c.sap)+'</b></div>';
      var tblW=function(list){ return '<table class="dense"><thead><tr><th>Dari</th><th>Ke</th><th>Shift</th><th>Jalur</th><th class="r">Qty Web</th></tr></thead><tbody>'+
        list.map(function(w){ return '<tr><td class="c"><b>'+esc(w.r.DARI)+'</b></td><td class="c"><b>'+esc(w.r.KE)+'</b></td><td class="c">'+w.r.SHIFT+'</td><td class="c">'+esc(String(w.r.JALUR||'-').replace('Jalur ',''))+'</td><td class="r num">'+n0(w.q)+'</td></tr>'; }).join('')+'</tbody></table>'; };
      var tblS=function(list){ return '<table class="dense"><thead><tr><th>No Material Document</th><th>Dari</th><th>Ke</th><th>FM</th><th class="r">Qty SAP</th></tr></thead><tbody>'+
        list.map(function(x){ return '<tr><td class="mono"><b>'+esc(x.p.md)+'</b></td><td class="c"><b>'+esc(x.p.dari)+'</b></td><td class="c"><b>'+esc(x.p.ke)+'</b></td><td class="mono">'+esc(x.p.fm||'-')+'</td><td class="r num">'+n0(x.q)+'</td></tr>'; }).join('')+'</tbody></table>'; };
      if(belumWeb.length) h+='<h3 style="margin:12px 0 8px;color:#9f1239">Belum masuk web — ada di SAP, tidak ada di web ('+n0(tBelum)+' L)</h3>'+tblS(belumWeb);
      if(kelebihanWeb.length) h+='<h3 style="margin:12px 0 8px;color:#9f1239">Kelebihan — ada di web, belum ada di SAP ('+n0(tLebih)+' L)</h3>'+tblW(kelebihanWeb);
      if(bedaQty.length) h+='<h3 style="margin:12px 0 8px;color:#9f1239">Qty beda — '+(tBeda>0?'kelebihan':'kekurangan')+' '+n0(Math.abs(tBeda))+' L</h3>'+
        '<table class="dense"><thead><tr><th>Dari</th><th>Ke</th><th>No Material Document</th><th class="r">Qty Web</th><th class="r">Qty SAP</th><th class="r">Selisih</th><th>Keterangan</th></tr></thead><tbody>'+
        bedaQty.map(function(x){ var df=x[0].q-x[1].q;
          return '<tr><td class="c"><b>'+esc(x[0].r.DARI)+'</b></td><td class="c"><b>'+esc(x[0].r.KE)+'</b></td><td class="mono">'+esc(x[1].p.md)+'</td><td class="r num">'+n0(x[0].q)+'</td><td class="r num">'+n0(x[1].q)+'</td><td class="r num"><b>'+n0(df)+'</b></td><td>'+(df>0?'Kelebihan di web':'Kekurangan di web')+'</td></tr>'; }).join('')+'</tbody></table>';
      if(cocok.length) h+='<h3 style="margin:12px 0 8px;color:#15803d">✓ ('+cocok.length+' transaksi, '+n0(sum(cocok,function(x){return x[0].q;}))+' L)</h3>'+
        '<table class="dense"><thead><tr><th>Dari</th><th>Ke</th><th>No Material Document</th><th class="r">Qty</th></tr></thead><tbody>'+
        cocok.map(function(x){ return '<tr><td class="c"><b>'+esc(x[0].r.DARI)+'</b></td><td class="c"><b>'+esc(x[0].r.KE)+'</b></td><td class="mono">'+esc(x[1].p.md)+'</td><td class="r num">'+n0(x[0].q)+'</td></tr>'; }).join('')+'</tbody></table>';
      if(!belumWeb.length&&!kelebihanWeb.length&&!bedaQty.length&&!cocok.length) h+='<div class="empty">Tidak ada transaksi</div>';
      modal('Presisi Transfer · '+c.code+' · '+c.dir+' · '+fdate(c.tanggal),'<div class="tbl-wrap">'+h+'</div>','<button class="btn ghost" data-close>Tutup</button>');
    }; });
  }).catch(fail);
}


/* Notifikasi approval: lonceng di header atas.
   - GL (GENERAL): RKB yang admin pilih GL-nya + deviasi bongkaran + Rekapan
     Transfer/Kelengkapan DONE CHECK yang ditujukan ke GL itu. Admin/SCM: semua
     yang menunggu approval GL + Form Refueling menunggu cek admin.
     Klik notifikasi -> Approval Dokumen.
   - Web penerimaan (RECEIVING): kabar deviasi sudah di-approve/ditolak GL.
     Tampilan/isi akun penerimaan tidak berubah selain lonceng ini. */
var FC_NOTIF={timer:null,busy:false,items:[],ids:null};
function fcNotifEligible(){
  if(!S.token||!S.user) return false;
  if(S.mode==='RECEIVING') return true;
  return S.mode==='GENERAL'&&isApprovalUser();
}
function fcNotifStop(){
  if(FC_NOTIF.timer) clearInterval(FC_NOTIF.timer);
  FC_NOTIF={timer:null,busy:false,items:[],ids:null};
  ['fcNotifBtn','fcNotifPanel','apDokBadge','kelNotifWrap'].forEach(function(id){ var e=document.getElementById(id); if(e) e.remove(); });
  if(typeof KEL_NOTIF!=='undefined') KEL_NOTIF.data=null;
}
function fcNotifSeen(){
  try{ return JSON.parse(localStorage.getItem('fcNotifRecvSeen:'+namaNorm(S.user&&S.user.name))||'[]'); }catch(e){ return []; }
}
function fcNotifMarkSeen(id){
  try{
    var k='fcNotifRecvSeen:'+namaNorm(S.user&&S.user.name), a=fcNotifSeen();
    if(a.indexOf(id)<0) a.push(id);
    localStorage.setItem(k,JSON.stringify(a.slice(-200)));
  }catch(e){}
  fcNotifDraw();
}
function fcNotifStart(){
  if(!fcNotifEligible()) return;
  var top=document.querySelector('header.top'); if(!top||document.getElementById('fcNotifBtn')) return;
  var b=document.createElement('button'); b.type='button'; b.id='fcNotifBtn'; b.className='fc-notif-btn';
  b.setAttribute('aria-label','Notifikasi'); b.title='Notifikasi';
  b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8"/><path d="M13.7 20a2 2 0 0 1-3.4 0"/></svg><span id="fcNotifBadge" class="fc-notif-badge hidden">0</span>';
  var user=top.querySelector('.user'); top.insertBefore(b,user||null);
  var panel=document.createElement('div'); panel.id='fcNotifPanel'; panel.className='fc-notif-panel hidden';
  document.body.appendChild(panel);
  b.onclick=function(ev){ ev.stopPropagation(); panel.classList.toggle('hidden'); fcNotifDraw(); };
  document.addEventListener('click',function(ev){
    if(!panel.classList.contains('hidden')&&!panel.contains(ev.target)&&ev.target!==b&&!b.contains(ev.target)) panel.classList.add('hidden');
  });
  fcNotifPoll();
  FC_NOTIF.timer=setInterval(fcNotifPoll,20000);
}
function fcNotifDraw(){
  var badge=document.getElementById('fcNotifBadge'), panel=document.getElementById('fcNotifPanel');
  if(!badge||!panel) return;
  var seen=fcNotifSeen();
  var n=S.mode==='RECEIVING'?FC_NOTIF.items.filter(function(x){ return seen.indexOf(x.id)<0; }).length:FC_NOTIF.items.length;
  var kelN=(typeof kelNotifCount==='function')?kelNotifCount():0;
  var total=n+kelN;
  badge.textContent=total>99?'99+':String(total); badge.classList.toggle('hidden',!total);
  var sb=document.querySelector('button[data-p="fu-rkb-approval"]');
  if(sb&&S.mode==='GENERAL'){
    var bb=document.getElementById('apDokBadge');
    if(!bb){ bb=document.createElement('span'); bb.id='apDokBadge'; bb.className='badge'; sb.appendChild(bb); }
    bb.textContent=n>99?'99+':String(n); bb.classList.toggle('hidden',!n);
  }
  panel.innerHTML='<div class="fc-notif-h"><b>Notifikasi approval</b><span>'+(S.mode==='RECEIVING'?n+' baru':FC_NOTIF.items.length+' menunggu')+'</span></div>'+
    (FC_NOTIF.items.length?FC_NOTIF.items.slice(0,20).map(function(x,i){
      var baru=S.mode==='RECEIVING'&&seen.indexOf(x.id)<0;
      return '<button type="button" class="fc-notif-it'+(baru?' baru':'')+'" data-fc-notif="'+i+'"><b>'+esc(x.judul)+'</b><span>'+esc(x.ket)+'</span></button>';
    }).join(''):'<div class="fc-notif-empty">Tidak ada notifikasi approval</div>')+
    '<div id="fcNotifKel"></div>';
  if(typeof kelNotifRenderInto==='function') kelNotifRenderInto(document.getElementById('fcNotifKel'));
  panel.querySelectorAll('[data-fc-notif]').forEach(function(el){
    el.onclick=function(){
      var x=FC_NOTIF.items[+el.dataset.fcNotif]; panel.classList.add('hidden');
      if(S.mode==='RECEIVING'){ fcNotifMarkSeen(x.id); goPage('fu-recv'); }
      else goPage('fu-rkb-approval');
    };
  });
}
function fcNotifSet(items){
  var ids=items.map(function(x){ return x.id; });
  if(FC_NOTIF.ids){
    var seen=fcNotifSeen();
    var baru=items.filter(function(x){ return FC_NOTIF.ids.indexOf(x.id)<0&&(S.mode!=='RECEIVING'||seen.indexOf(x.id)<0); });
    if(baru.length) toast('🔔 '+baru[0].judul+(baru.length>1?' (+'+(baru.length-1)+' lagi)':''),6000);
  }
  FC_NOTIF.items=items; FC_NOTIF.ids=ids; fcNotifDraw();
}
function fcNotifPoll(){
  if(FC_NOTIF.busy||!fcNotifEligible()||document.hidden) return;
  FC_NOTIF.busy=true;
  var done=function(){ FC_NOTIF.busy=false; };
  if(S.mode==='RECEIVING'){
    run('apiRecvApprovalDone',S.token).then(function(rows){
      fcNotifSet((rows||[]).map(function(r){
        var ok=r.approval_status==='APPROVED';
        return {id:'recv-done:'+r.id+':'+r.approval_status,
          judul:'Deviasi penerimaan '+(ok?'di-approve':'ditolak')+' GL',
          ket:(r.no_dokumen||'-')+' · '+(r.jalur||'-')+' → '+(r.storage||'-')+' · oleh '+(r.approval_by||'GL')};
      }));
    }).catch(function(){}).then(done,done);
    return;
  }
  var admin=isApprovalAdmin(), kosong=function(){ return []; };
  Promise.all([
    run('apiRkb',S.token).catch(kosong),
    run('apiRecvApprovalList',S.token).catch(kosong),
    run('apiRekapanForms',S.token).catch(kosong),
    fetch('/api/kelengkapan/forms',{headers:{Authorization:'Bearer '+S.token}}).then(function(r){ return r.json(); }).then(function(j){ return j.forms||[]; }).catch(kosong)
  ]).then(function(x){
    if(!fcNotifEligible()||S.mode!=='GENERAL') return;
    var items=[];
    (x[0]||[]).filter(function(r){ return rkbPending(r)&&(admin||rkbMine(r)); }).forEach(function(r){
      items.push({id:'rkb:'+r.id,judul:'RKB menunggu approval GL',ket:rkbNo(r)+' · '+r.items.length+' barang · GL '+(r.gl||'-')});
    });
    (x[1]||[]).forEach(function(r){
      items.push({id:'recv:'+r.ID,judul:'Deviasi bongkaran menunggu approval GL',
        ket:(r.NO_DOKUMEN||'-')+' · '+(r.JALUR||'-')+' → '+(r.STORAGE||'-')+' · GL '+(r.APPROVAL_GL||'-')});
    });
    (x[2]||[]).filter(function(f){ return isTrfRekF(f)?(admin?['MENUNGGU CHECK','DONE CHECK'].indexOf(f.status)>=0:f.status==='DONE CHECK'&&rkbMine(f)):(admin&&f.status==='MENUNGGU CHECK'); }).forEach(function(f){
      items.push({id:'rek:'+f.id+':'+f.status,judul:isTrfRekF(f)?'Rekapan Transfer menunggu approval':'Form Refueling menunggu cek admin',
        ket:f.nomor+' · '+f.status+(isTrfRekF(f)?' · GL '+(f.gl||'-'):'')});
    });
    (x[3]||[]).filter(function(f){ return f.jenis!=='INSPEKSI'&&(admin?['MENUNGGU CHECK','DONE CHECK'].indexOf(f.status)>=0:f.status==='DONE CHECK'&&rkbMine(f)); }).forEach(function(f){
      items.push({id:'kel:'+f.id+':'+f.status,judul:'Kelengkapan FT menunggu approval',
        ket:f.nomor+' · FT '+f.ft+' · '+f.status+' · GL '+(f.gl||'-')});
    });
    fcNotifSet(items);
  }).catch(function(){}).then(done,done);
}


/* Refresh global: satu tombol di header samping notifikasi (web General saja).
   Klik = muat ulang data halaman aktif saja; tidak reload halaman, tidak balik
   Dashboard. Filter/isian/scroll dipertahankan. Modal/file belum disimpan:
   refresh ditunda agar isian tidak hilang. Akun penerimaan/transfer/operator
   tidak disentuh. */
var FC_REFRESH={busy:false};
function fcRefreshEligible(){
  return !!(S.token&&S.user&&S.mode==='GENERAL'&&String(S.user.role||'').toUpperCase()!=='OPERATOR');
}
function fcRefreshStop(){
  FC_REFRESH.busy=false;
  var e=document.getElementById('fcRefreshBtn'); if(e) e.remove();
}
function fcRefreshStart(){
  if(!fcRefreshEligible()) return;
  var top=document.querySelector('header.top'); if(!top||document.getElementById('fcRefreshBtn')) return;
  var b=document.createElement('button'); b.type='button'; b.id='fcRefreshBtn';
  b.className='fc-notif-btn fc-refresh-btn'; b.title='Refresh halaman ini'; b.setAttribute('aria-label','Refresh halaman ini');
  b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10"></polyline><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path></svg>';
  var notif=document.getElementById('fcNotifBtn'), user=top.querySelector('.user');
  top.insertBefore(b,notif||user||null);   // tepat di samping ikon notifikasi bila ada
  b.onclick=function(){ fcRefreshPage(); };
}
function fcRefreshKey(el,idx){
  if(el.id) return '#'+el.id;
  var d=el.dataset||{}, parts=[el.tagName,el.getAttribute('name')||'',el.className||''];
  ['p','k','id','code','ft','item','idx','i'].forEach(function(k){ if(d[k]!=null) parts.push(k+'='+d[k]); });
  return parts.join('|')+'|'+idx;
}
function fcRefreshSnapshot(){
  var page=document.getElementById('page'), snap={y:window.scrollY,x:window.scrollX,controls:{},details:{},scrolls:{},segs:{}};
  if(!page) return snap;
  page.querySelectorAll('input,select,textarea').forEach(function(el,i){
    if(el.type==='file'||el.type==='password') return;
    snap.controls[fcRefreshKey(el,i)]={value:el.value,checked:!!el.checked};
  });
  page.querySelectorAll('details').forEach(function(el,i){ snap.details[el.dataset.keep||('d'+i)]=!!el.open; });
  page.querySelectorAll('.seg').forEach(function(el,i){ var on=el.querySelector('button.on');
    snap.segs[el.dataset.for||el.dataset.i||('g'+i)]=on?on.dataset.v:null; });
  page.querySelectorAll('.tbl-wrap,.u-h320,.u-h340,.u-h420').forEach(function(el,i){
    if(el.scrollTop||el.scrollLeft) snap.scrolls[el.id||('s'+i)]=[el.scrollTop,el.scrollLeft];
  });
  return snap;
}
function fcRefreshRestore(snap,dispatch){
  var page=document.getElementById('page'); if(!page||!snap) return;
  page.querySelectorAll('input,select,textarea').forEach(function(el,i){
    if(el.type==='file'||el.type==='password') return;
    var v=snap.controls[fcRefreshKey(el,i)]; if(!v) return;
    var before=el.value, beforeChecked=!!el.checked;
    if(el.type==='checkbox'||el.type==='radio') el.checked=v.checked;
    else if(el.tagName==='SELECT'){
      if([].some.call(el.options,function(o){return o.value===v.value;})) el.value=v.value;
    }else el.value=v.value;
    var changed=before!==el.value||beforeChecked!==!!el.checked;
    var filterLike=el.classList.contains('q')||/Q$/.test(el.id||'')||!!el.closest('.rd-fb,.rp-fb,.tb-bar,.flt,.fbar,.page-h');
    if(dispatch&&changed&&filterLike){
      el.dispatchEvent(new Event(el.tagName==='SELECT'||el.type==='date'||el.type==='month'?'change':'input',{bubbles:true}));
    }
  });
  page.querySelectorAll('details').forEach(function(el,i){
    var k=el.dataset.keep||('d'+i); if(k in snap.details) el.open=snap.details[k];
  });
  page.querySelectorAll('.seg').forEach(function(el,i){ var v=snap.segs&&snap.segs[el.dataset.for||el.dataset.i||('g'+i)];
    if(v!=null) el.querySelectorAll('button').forEach(function(b){ b.classList.toggle('on',b.dataset.v===v); }); });
  page.querySelectorAll('.tbl-wrap,.u-h320,.u-h340,.u-h420').forEach(function(el,i){
    var v=snap.scrolls[el.id||('s'+i)]; if(v){ el.scrollTop=v[0]; el.scrollLeft=v[1]; }
  });
  window.scrollTo(snap.x||0,snap.y||0);
}
function fcRefreshWait(page,snap){
  return new Promise(function(resolve){
    var el=document.getElementById('page'), quiet=null, done=false;
    var finish=function(){ if(done) return; done=true; if(obs) obs.disconnect(); clearTimeout(quiet); clearTimeout(max);
      fcRefreshRestore(snap,true); setTimeout(function(){ if(S.page===page) fcRefreshRestore(snap,false); },250); resolve(); };
    var obs=window.MutationObserver&&el?new MutationObserver(function(){
      if(S.page!==page){ finish(); return; }
      fcRefreshRestore(snap,false);
      clearTimeout(quiet); quiet=setTimeout(finish,650);
    }):null;
    if(obs) obs.observe(el,{childList:true,subtree:true});
    quiet=setTimeout(finish,650);
    var max=setTimeout(finish,9000);
  });
}
function fcRefreshPage(){
  if(FC_REFRESH.busy||!fcRefreshEligible()) return Promise.resolve(false);
  if(document.querySelector('#modalRoot .modal')){ toast('Tutup form dulu, baru Refresh. Isianmu tidak diubah.'); return Promise.resolve(false); }
  var adaFile=[].some.call(document.querySelectorAll('#page input[type="file"]'),function(x){return x.files&&x.files.length;});
  if(adaFile){ toast('File belum diupload. Selesaikan dulu, baru Refresh.'); return Promise.resolve(false); }
  if(S.page==='upload'&&[].some.call(document.querySelectorAll('#page button[id^="go"],#page button[id^="fgo"]'),function(x){return !x.disabled;})){
    toast('Preview upload belum disimpan. Upload dulu, baru Refresh.'); return Promise.resolve(false); }
  var page=S.page, snap=fcRefreshSnapshot(), btn=document.getElementById('fcRefreshBtn');
  FC_REFRESH.busy=true;
  if(btn){ btn.disabled=true; btn.classList.add('spin'); btn.setAttribute('aria-busy','true'); }
  var kerja;
  rcClear();
  if(page==='fu-recv'&&typeof F.recvRefresh==='function'){
    kerja=F.recvRefresh();
  }else if(page==='dash'){
    var rg=F.dsRng;
    kerja=rg?run('apiDashboard',S.token,rg[0],rg[1]).then(function(R){
      if(S.page==='dash'){ F.dsR=R; dashHead(R); dashBody(R); liveStamp('dsLive'); }
    }):Promise.resolve(render());
  }else if(page==='fu-stock'){
    pgFStock(); kerja=fcRefreshWait(page,snap);
  }else if(page==='fu-peta-hd'&&typeof ofaLoad==='function'){
    kerja=ofaLoad();
  }else if(page==='fu-sla-hd'&&typeof slahdLoad==='function'){
    slahdLoad(); kerja=fcRefreshWait(page,snap);
  }else if(page==='fu-peta-hd'&&typeof ofaLoad==='function'){
    ofaLoad(); kerja=fcRefreshWait(page,snap);
  }else if(page.indexOf('fu-')!==0&&page.indexOf('tp-')!==0&&S.data&&S.data.month){
    kerja=loadMonth(S.data.month).then(function(){ return fcRefreshWait(page,snap); });
  }else{
    kerja=run('apiFuelRefresh',S.token).catch(function(){}).then(function(){
      if(S.page!==page) return;
      F.init=null; F.units=null; F.gl=null; render();
      return fcRefreshWait(page,snap);
    });
  }
  return Promise.resolve(kerja).then(function(){
    if(S.page===page) fcRefreshRestore(snap,true);
    toast('Data halaman diperbarui');
    return true;
  }).catch(function(e){ fail(e); return false; }).then(function(ok){
    FC_REFRESH.busy=false;
    if(btn){ btn.disabled=false; btn.classList.remove('spin'); btn.removeAttribute('aria-busy'); }
    return ok;
  });
}
