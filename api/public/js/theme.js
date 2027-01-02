/* FuelCenter theme helper: light/dark mode (button in the menu, saved in this browser) and the bottom tab bar for phones.
   Dark mode is set here, in <head>, before the page draws, so the page never flashes light first. */
(function(){
  var K='fc-theme', root=document.documentElement;
  function saved(){ try{ return localStorage.getItem(K); }catch(e){ return null; } }
  function apply(t){ if(t==='dark') root.setAttribute('data-theme','dark'); else root.removeAttribute('data-theme');
    var m=document.querySelector('meta[name=theme-color]'); if(m) m.setAttribute('content',t==='dark'?'#161618':'#F1F0EE');
    var b=document.getElementById('themeBtn'); if(b){ var s=b.querySelector('span'); if(s) s.textContent=t==='dark'?'Mode terang':'Mode gelap'; b.setAttribute('aria-pressed',t==='dark'?'true':'false'); } }
  apply(saved()==='dark'?'dark':'light');
  window.FCtheme={ get:function(){ return root.getAttribute('data-theme')==='dark'?'dark':'light'; },
    set:function(t){ t=t==='dark'?'dark':'light'; try{ localStorage.setItem(K,t); }catch(e){} apply(t); } };
  function ready(f){ if(document.readyState!=='loading') f(); else document.addEventListener('DOMContentLoaded',f); }
  ready(function(){ apply(window.FCtheme.get()); var b=document.getElementById('themeBtn');
    if(b) b.addEventListener('click',function(){ window.FCtheme.set(window.FCtheme.get()==='dark'?'light':'dark'); }); });
})();
/* FuelCenter theme helper (redesign Tahap 2): bottom tab bar HP, label menu ALL CAPS via CSS,
   keadaan buka/tutup grup diingat, pencarian menu (Ctrl+K / "/"), breadcrumb Title Case.
   Hanya MENGKLIK tombol sidebar yang ada — permission, mode login, dan registrasi halaman
   tetap persis seperti keputusan halaman. */
(function(){
  function ready(f){ if(document.readyState!=='loading') f(); else document.addEventListener('DOMContentLoaded',f); }
  var KEEP={SS6:1,SAP:1,BA:1,PO:1,FT:1,KPI:1,SLA:1,HM:1,GPS:1,ID:1,PT:1,SCM:1,GL:1,LV:1,BIB:1,ENG:1,SES:1,AMM:1,TV:1};
  var SMALL={VS:1,PER:1,DAN:1,DI:1,KE:1,DARI:1,UNTUK:1,ATAU:1};
  function titleCase(s){
    return String(s||'').replace(/[A-Za-z][A-Za-z0-9]*/g,function(w,off,full){
      var u=w.toUpperCase();
      if(KEEP[u]) return u;
      if(SMALL[u] && /[A-Za-z]/.test(full.slice(0,off))) return u.toLowerCase();
      return u.charAt(0)+u.slice(1).toLowerCase();
    });
  }
  ready(function(){
    var app=document.getElementById('app'); if(!app) return;
    var tabs=document.getElementById('tabs');

    /* ---------- keadaan buka/tutup grup diingat per browser ---------- */
    var LS='fcNavOpen';
    function navState(){ try{ return JSON.parse(localStorage.getItem(LS)||'{}'); }catch(e){ return {}; } }
    function groupKey(g){
      if(g.classList.contains('ng')) return g.dataset.l||'';
      var sp=g.querySelector('.grp2>span:not(.ch)');
      return 'BA:'+((sp&&(sp.dataset.orig||sp.textContent.trim()))||'');
    }
    if(tabs){
      var st=navState();
      tabs.querySelectorAll('.ng,.ng2').forEach(function(g){
        var k=groupKey(g);
        if(k && Object.prototype.hasOwnProperty.call(st,k)) g.classList.toggle('open',!!st[k]);
      });
      tabs.addEventListener('click',function(e){
        var h=e.target.closest('.grp,.grp2'); if(!h) return;
        setTimeout(function(){
          var s=navState(), g=h.parentNode;
          s[groupKey(g)]=g.classList.contains('open');
          try{ localStorage.setItem(LS,JSON.stringify(s)); }catch(err){}
        },0);
      });
    }

    /* ---------- breadcrumb Title Case (goPage menulis label grup apa adanya) ---------- */
    var crumb=document.getElementById('crumb'), crumbBusy=false;
    function fixCrumb(){
      if(!crumb||crumbBusy) return; crumbBusy=true;
      crumb.childNodes.forEach(function(n){
        if(n.nodeType===3||(n.nodeType===1&&n.tagName==='B')){
          var t=titleCase(n.textContent);
          if(t!==n.textContent) n.textContent=t;
        }
      });
      crumbBusy=false;
    }
    if(crumb) new MutationObserver(fixCrumb).observe(crumb,{childList:true,subtree:true,characterData:true});

    /* ---------- pencarian menu: klik tombol nav existing ---------- */
    var top=document.querySelector('header.top');
    var overlay=document.createElement('div'); overlay.id='fcSearch';
    overlay.innerHTML='<div class="box" role="dialog" aria-label="Cari menu">'+
      '<input type="text" placeholder="Cari menu…" aria-label="Cari menu" autocomplete="off">'+
      '<div class="list" role="listbox"></div></div>';
    document.body.appendChild(overlay);
    var sInput=overlay.querySelector('input'), sList=overlay.querySelector('.list'), sItems=[], sSel=0;
    function menuEntries(){
      if(!tabs) return [];
      var out=[];
      tabs.querySelectorAll('button[data-p]').forEach(function(b){
        if(b.classList.contains('hidden')||b.closest('.hidden')) return;
        var name=(b.dataset.l?titleCase(b.dataset.l):(b.dataset.t||''));
        if(!name){ var t=''; b.childNodes.forEach(function(n){ if(n.nodeType===3) t+=n.textContent; }); name=t.trim(); }
        var parts=[], ng=b.closest('.ng');
        if(ng&&ng.dataset.l) parts.push(titleCase(ng.dataset.l));
        var tg=b.closest('.tg'); if(tg&&tg.dataset.l) parts.push(tg.dataset.l);
        if(b.dataset.s) parts.push(titleCase(b.dataset.s));
        out.push({btn:b,name:name,ctx:parts.join(' / ')});
      });
      return out;
    }
    function renderSearch(q){
      q=(q||'').trim().toLowerCase();
      sItems=menuEntries().filter(function(it){
        return !q || (it.name+' '+it.ctx).toLowerCase().indexOf(q)>=0;
      }).slice(0,12);
      sSel=0;
      sList.innerHTML=sItems.length?sItems.map(function(it,i){
        return '<button type="button" class="it'+(i===0?' sel':'')+'" role="option" data-i="'+i+'">'+
          it.name.replace(/</g,'&lt;')+(it.ctx?'<small>'+it.ctx.replace(/</g,'&lt;')+'</small>':'')+'</button>';
      }).join(''):'<div class="none">Tidak ada menu yang cocok.</div>';
    }
    function openSearch(){
      if(app.classList.contains('hidden')) return;
      overlay.classList.add('on'); sInput.value=''; renderSearch('');
      setTimeout(function(){ sInput.focus(); },0);
    }
    function closeSearch(){ overlay.classList.remove('on'); }
    function pick(i){ var it=sItems[i]; if(!it) return; closeSearch(); it.btn.click(); }
    sInput.addEventListener('input',function(){ renderSearch(sInput.value); });
    sInput.addEventListener('keydown',function(e){
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){
        e.preventDefault();
        sSel=Math.max(0,Math.min(sItems.length-1,sSel+(e.key==='ArrowDown'?1:-1)));
        sList.querySelectorAll('.it').forEach(function(el,i){ el.classList.toggle('sel',i===sSel); });
        var sel=sList.querySelector('.it.sel'); if(sel) sel.scrollIntoView({block:'nearest'});
      }else if(e.key==='Enter'){ e.preventDefault(); pick(sSel); }
      else if(e.key==='Escape'){ closeSearch(); }
    });
    sList.addEventListener('click',function(e){
      var b=e.target.closest('.it'); if(b) pick(+b.dataset.i);
    });
    overlay.addEventListener('click',function(e){ if(e.target===overlay) closeSearch(); });
    document.addEventListener('keydown',function(e){
      var t=e.target, typing=t&&(t.tagName==='INPUT'||t.tagName==='TEXTAREA'||t.tagName==='SELECT'||t.isContentEditable);
      if((e.ctrlKey||e.metaKey)&&String(e.key).toLowerCase()==='k'){ e.preventDefault(); openSearch(); }
      else if(e.key==='/'&&!typing&&!overlay.classList.contains('on')){ e.preventDefault(); openSearch(); }
      else if(e.key==='Escape'&&overlay.classList.contains('on')) closeSearch();
    });
    if(top){
      var sBtn=document.createElement('button');
      sBtn.type='button'; sBtn.id='fcSearchBtn'; sBtn.setAttribute('aria-label','Cari menu');
      sBtn.innerHTML='<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>'+
        '<span class="lbl">Cari menu</span><kbd>Ctrl K</kbd>';
      sBtn.addEventListener('click',openSearch);
      var sp=top.querySelector('.sp');
      if(sp) top.insertBefore(sBtn,sp); else top.appendChild(sBtn);
    }

    /* ---------- bottom tab bar HP (existing) ---------- */
    var IC={
      dash:'<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>',
      recv:'<svg viewBox="0 0 24 24"><path d="M12 3v12M7 10l5 5 5-5M4 20h16"/></svg>',
      trf:'<svg viewBox="0 0 24 24"><path d="M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4"/></svg>',
      ft:'<svg viewBox="0 0 24 24"><path d="M2 6h12v10H2zM14 9h4l3 3v4h-7"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/></svg>',
      menu:'<svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h16"/></svg>'
    };
    var TABS=[['dash','Dashboard','dash'],['fu-recv','Penerimaan','recv'],['fu-trf','Transfer','trf'],['fu-ft','Fuel Truck','ft'],['','Menu','menu']];
    var bar=document.createElement('nav'); bar.id='fcTabbar'; bar.setAttribute('aria-label','Navigasi utama');
    bar.innerHTML=TABS.map(function(t){ return '<button type="button" data-t="'+t[0]+'" aria-label="'+t[1]+'">'+IC[t[2]]+'<span>'+t[1]+'</span></button>'; }).join('');
    app.parentNode.insertBefore(bar,app.nextSibling);
    function navBtn(p){ var b=document.querySelector('#tabs button[data-p="'+p+'"]'); return b&&!b.classList.contains('hidden')?b:null; }
    function sync(){
      var cur=window.S&&window.S.page, any=false;
      bar.querySelectorAll('button').forEach(function(b){
        var p=b.getAttribute('data-t');
        if(p){ var ok=!!navBtn(p); b.classList.toggle('hid',!ok); b.classList.toggle('on',ok&&p===cur); if(ok&&p===cur) any=true; b.setAttribute('aria-current',ok&&p===cur?'page':'false'); }
      });
      var m=bar.querySelector('[data-t=""]'); m.classList.toggle('on',!any&&!!cur);
    }
    bar.addEventListener('click',function(e){
      var b=e.target.closest('button'); if(!b) return; var p=b.getAttribute('data-t');
      if(!p){ var h=document.getElementById('hamBtn'); if(h) h.click(); return; }
      var nb=navBtn(p); if(nb) nb.click();
    });
    if(crumb) new MutationObserver(sync).observe(crumb,{childList:true,subtree:true,characterData:true});
    new MutationObserver(sync).observe(app,{attributes:true,attributeFilter:['class']});
    new MutationObserver(sync).observe(tabs||app,{subtree:true,attributes:true,attributeFilter:['class']});
    sync();
  });
})();

/* ===== Tahap 3 — komponen inti §5: toast berjenjang, modal fokus, skeleton, ikon SVG ===== */
(function(){
  function ready(f){ if(document.readyState!=='loading') f(); else document.addEventListener('DOMContentLoaded',f); }
  var ICON={
    ok:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/></svg>',
    bad:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg>',
    warn:'<svg viewBox="0 0 24 24"><path d="M12 4L2.5 20h19z"/><path d="M12 10v4M12 17.5v.5"/></svg>',
    info:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5V8"/></svg>',
    dl:'<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 10l5 5 5-5M4 20h16"/></svg>',
    pr:'<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V3h12v6M6 18H4V9h16v9h-2M6 14h12v7H6z"/></svg>'
  };
  ready(function(){
    /* --- toast berjenjang: bungkus toast() existing, klasifikasi dari isi pesan --- */
    if(typeof window.toast==='function' && !window.toast._fc3){
      var origToast=window.toast;
      var wrapped=function(msg,ms){
        var t=document.getElementById('toast'); if(!t){ origToast(msg,ms); return; }
        var raw=String(msg==null?'':msg), clean=raw.replace(/^[⚠✔✓👍\s]+/,'');
        var kind='info';
        if(/^⚠/.test(raw)||/gagal|error|tidak bisa|ditolak|wajib|belum lengkap/i.test(clean)) kind='bad';
        else if(/berhasil|tersimpan|selesai|terkirim|dihapus|diperbarui|✔|✓/i.test(raw)) kind='ok';
        else if(/peringatan|hati-hati|mendekati|hold|ditahan/i.test(clean)) kind='warn';
        t.className='t-'+kind; t.setAttribute('role',kind==='bad'?'alert':'status');
        t.innerHTML='<span class="t-ic">'+ICON[kind]+'</span><span class="t-msg"></span>'+
          '<button type="button" class="t-x" aria-label="Tutup pemberitahuan">×</button>';
        t.querySelector('.t-msg').textContent=clean;
        t.querySelector('.t-x').onclick=function(){ t.classList.add('hidden'); clearTimeout(wrapped._t); };
        clearTimeout(wrapped._t);
        if(kind!=='bad') wrapped._t=setTimeout(function(){ t.classList.add('hidden'); }, ms||(kind==='ok'?4000:5000));
      };
      wrapped._fc3=1; window.toast=wrapped;
    }
    /* --- konfirmasi destruktif: tombol akhir solid danger + kata kerja --- */
    if(typeof window.confirmBox==='function' && !window.confirmBox._fc3){
      var origConfirm=window.confirmBox;
      var wrappedConfirm=function(title,msg,ok){
        origConfirm(title,msg,ok);
        var b=document.getElementById('cOk'); if(!b) return;
        b.classList.add('danger-solid');
        var t=String(title||'');
        if(/hapus/i.test(t)) b.textContent='Hapus';
        else if(/reset/i.test(t)) b.textContent='Reset';
        else if(/nonaktif|matikan|tahan/i.test(t)) b.textContent='Ya, lanjutkan';
        setTimeout(function(){ b.focus(); },0);
      };
      wrappedConfirm._fc3=1; window.confirmBox=wrappedConfirm;
    }
    /* --- modal: fokus masuk, trap Tab, fokus kembali --- */
    var modalRoot=document.getElementById('modalRoot'), lastFocus=null;
    if(modalRoot){
      new MutationObserver(function(){
        var m=modalRoot.querySelector('.modal');
        if(m && !m.dataset.fcFocus){
          m.dataset.fcFocus='1'; lastFocus=document.activeElement;
          var f=m.querySelector('input:not([type=hidden]),select,textarea')||m.querySelector('[data-close]');
          if(f) setTimeout(function(){ try{f.focus();}catch(e){} },0);
        }else if(!m && lastFocus && document.contains(lastFocus)){
          try{ lastFocus.focus(); }catch(e){} lastFocus=null;
        }
      }).observe(modalRoot,{childList:true});
      document.addEventListener('keydown',function(e){
        if(e.key!=='Tab') return;
        var m=modalRoot.querySelector('.modal'); if(!m) return;
        var els=[].slice.call(m.querySelectorAll('button,input,select,textarea,a[href],[tabindex]'))
          .filter(function(el){ return !el.disabled && el.offsetParent!==null; });
        if(!els.length) return;
        var first=els[0], last=els[els.length-1];
        if(e.shiftKey && document.activeElement===first){ e.preventDefault(); last.focus(); }
        else if(!e.shiftKey && document.activeElement===last){ e.preventDefault(); first.focus(); }
      });
    }
    /* --- empty "Memuat…" -> skeleton; emoji ikon tombol -> SVG --- */
    function polish(root){
      if(!root) return;
      root.querySelectorAll('.empty').forEach(function(el){
        var txt=(el.textContent||'').trim();
        if(/^Memuat/.test(txt) && !el.dataset.fcSkel){
          el.dataset.fcSkel='1'; el.setAttribute('aria-busy','true'); el.setAttribute('aria-label',txt);
          el.innerHTML='<span class="skel-row" aria-hidden="true"><span class="skel" style="width:42%"></span>'+
            '<span class="skel"></span><span class="skel" style="width:78%"></span><span class="skel" style="width:60%"></span></span>';
        }
        if(txt.indexOf('👍')>=0) el.textContent=txt.replace(/\s*👍\s*/g,'').trim();
      });
      root.querySelectorAll('button').forEach(function(b){
        if(b.dataset.fcIcon) return;
        var t=b.textContent||'';
        if(t.indexOf('⬇')>=0){ b.dataset.fcIcon='1'; b.innerHTML=ICON.dl+' '+b.innerHTML.replace(/⬇\s*/g,''); }
        else if(t.indexOf('🖨')>=0){ b.dataset.fcIcon='1'; b.innerHTML=ICON.pr+' '+b.innerHTML.replace(/🖨\s*/g,''); }
      });
    }
    var page=document.getElementById('page'), timer=null;
    function schedule(){ clearTimeout(timer); timer=setTimeout(function(){ polish(page); polish(modalRoot); },60); }
    if(page) new MutationObserver(schedule).observe(page,{childList:true,subtree:true});
    if(modalRoot) new MutationObserver(schedule).observe(modalRoot,{childList:true,subtree:true});
    schedule();
  });
})();

/* ===== Tahap 4 — deskripsi page header per halaman §6 + keterangan mode login ===== */
(function(){
  function ready(f){ if(document.readyState!=='loading') f(); else document.addEventListener('DOMContentLoaded',f); }
  var DESC={};
  ready(function(){
    var page=document.getElementById('page'); if(!page) return;
    var timer=null;
    function apply(){
      var head=page.querySelector('.page-h'); if(!head) return;
      var h2=head.querySelector('h2'); if(!h2) return;
      var id=(window.S&&window.S.page)||'';
      var desc=DESC[id]||'';
      if(!desc) return;
      var box=h2.parentNode, old=box.querySelector('.page-desc');
      if(old){ if(old.textContent!==desc) old.textContent=desc; return; }
      if(box.querySelector('p')) return;
      var p=document.createElement('p'); p.className='page-desc'; p.textContent=desc;
      h2.insertAdjacentElement('afterend',p);
    }
    new MutationObserver(function(){ clearTimeout(timer); timer=setTimeout(apply,60); })
      .observe(page,{childList:true,subtree:false});
    apply();
    /* keterangan mode login */
    var mode=document.getElementById('lgMode');
    if(mode && mode.style.display!=='none' && !document.querySelector('.lg-mode-desc')){
      var d=document.createElement('div'); d.className='lg-mode-desc';
      var TXT={GENERAL:'General: dashboard, laporan, dan master data.',
        TRANSFER:'Transfer: input transfer stock di lapangan.',
        RECEIVING:'Receiving: Dashboard Tangki maintank saja.'};
      function upd(){ var on=mode.querySelector('button.on'); d.textContent=TXT[on?on.dataset.v:'GENERAL']||TXT.GENERAL; }
      mode.insertAdjacentElement('afterend',d); upd();
      mode.addEventListener('click',function(){ setTimeout(upd,0); });
    }
  });
})();

/* ===== Tahap 5 — aksesibilitas: tabel bisa scroll keyboard, label tombol ikon ===== */
(function(){
  function ready(f){ if(document.readyState!=='loading') f(); else document.addEventListener('DOMContentLoaded',f); }
  ready(function(){
    var page=document.getElementById('page'); if(!page) return;
    var timer=null;
    function apply(){
      page.querySelectorAll('.tbl-wrap').forEach(function(w){
        if(!w.hasAttribute('tabindex')) w.setAttribute('tabindex','0');
        if(!w.hasAttribute('role')) w.setAttribute('role','region');
        if(!w.hasAttribute('aria-label')) w.setAttribute('aria-label','Tabel data, gulir untuk melihat kolom lain');
      });
      page.querySelectorAll('button').forEach(function(b){
        var t=(b.textContent||'').trim();
        if(!t && b.title && !b.getAttribute('aria-label')) b.setAttribute('aria-label',b.title);
      });
    }
    new MutationObserver(function(){ clearTimeout(timer); timer=setTimeout(apply,80); })
      .observe(page,{childList:true,subtree:true});
    apply();
  });
})();

/* ===== Scroll tabel semua menu seperti Monitoring Sarana =====
   Tabel menu yang belum punya .tbl-wrap dibungkus otomatis. CSS theme.css
   membatasi tinggi dan membuat area putih tabel scroll di dalam tabel.
   Preview dokumen/print dan tabel bersarang tidak diubah. */
(function(){
  function ready(f){ if(document.readyState!=='loading') f(); else document.addEventListener('DOMContentLoaded',f); }
  ready(function(){
    var roots=[document.getElementById('page'),document.getElementById('modalRoot')].filter(Boolean);
    if(!roots.length) return;
    var timer=null;
    function skip(table){
      return !table.parentNode || table.dataset.fcNoScroll==='1' ||
        table.closest('.tbl-wrap,table,.bx-pv,.pg,.print-area,#printArea,.no-scroll,.fc-no-scroll,[data-no-scroll]');
    }
    function apply(){
      roots.forEach(function(root){
        root.querySelectorAll('table').forEach(function(table){
          if(skip(table)) return;
          var wrap=document.createElement('div');
          wrap.className='tbl-wrap fc-scroll-auto';
          table.parentNode.insertBefore(wrap,table);
          wrap.appendChild(table);
        });
        root.querySelectorAll('.tbl-wrap').forEach(function(w){
          if(!w.hasAttribute('tabindex')) w.setAttribute('tabindex','0');
          if(!w.hasAttribute('role')) w.setAttribute('role','region');
          if(!w.hasAttribute('aria-label')) w.setAttribute('aria-label','Tabel data, gulir di dalam tabel untuk melihat baris dan kolom lain');
        });
      });
    }
    function schedule(){ clearTimeout(timer); timer=setTimeout(apply,40); }
    roots.forEach(function(root){
      new MutationObserver(schedule).observe(root,{childList:true,subtree:true});
    });
    apply();
  });
})();

/* ===== Detail transaksi: Show 10-150/All seperti Monitoring Sarana =====
   Tabel data >10 baris di #page/modal yang belum punya Show entries
   dibatasi tampilannya: Show 10/25/50/100/150/All + Search + pagination.
   Data tidak diubah; Export/BA tetap memakai semua data. Preview/print
   dan tabel bersarang dilewati; saat print semua baris tampil lagi (CSS). */
(function(){
  function ready(f){ if(document.readyState!=='loading') f(); else document.addEventListener('DOMContentLoaded',f); }
  ready(function(){
    var roots=[document.getElementById('page'),document.getElementById('modalRoot')].filter(Boolean);
    if(!roots.length) return;
    var KEY='fcDetailShowLim', timer=null;
    function lsGet(){ try{ var v=localStorage.getItem(KEY); return v==null?10:+v; }catch(e){ return 10; } }
    function lsSet(v){ try{ localStorage.setItem(KEY,String(v)); }catch(e){} }
    function dataRows(table){
      return [].slice.call(table.querySelectorAll('tbody tr')).filter(function(tr){
        if(tr.querySelector('td.empty')) return false;
        if(tr.classList.contains('total')||tr.classList.contains('tot')||
           tr.classList.contains('foot')||tr.classList.contains('sum')||tr.dataset.total) return false;
        var cells=tr.children;
        if(cells.length===1 && (+cells[0].getAttribute('colspan')||1)>1) return false;
        return true;
      });
    }
    function hasOwnShow(table){
      if(table.closest('.bx-dt')) return true;
      var card=table.closest('.card,.modal,.bx-panel')||table.parentNode;
      if(!card||!card.querySelectorAll) return false;
      var sels=card.querySelectorAll('select'), i, j, opts, vals;
      for(i=0;i<sels.length;i++){
        if(sels[i].closest('.fc-dshow-bar')) continue;
        opts=sels[i].options; vals=[];
        for(j=0;j<opts.length;j++) vals.push(String(opts[j].value));
        if(vals.indexOf('10')>=0 && vals.indexOf('150')>=0 &&
           (vals.indexOf('0')>=0||vals.indexOf('all')>=0)) return true;
      }
      return false;
    }
    function skip(table){
      return !table.parentNode || table.dataset.fcDetailShow==='1' ||
        table.dataset.fcNoScroll==='1' || table.dataset.fcNoShow==='1' ||
        table.closest('table,.bx-pv,.pg,.print-area,#printArea,.no-scroll,.fc-no-scroll,[data-no-scroll],[data-fc-no-show]') ||
        hasOwnShow(table);
    }
    function enhance(table){
      var rows=dataRows(table);
      if(rows.length<=10) return;
      var wrap=table.closest('.tbl-wrap');
      if(!wrap){
        wrap=document.createElement('div');
        wrap.className='tbl-wrap fc-scroll-auto';
        table.parentNode.insertBefore(wrap,table);
        wrap.appendChild(table);
      }
      table.dataset.fcDetailShow='1';
      table.classList.add('fc-detail-show-table');
      var label=(table.getAttribute('aria-label')||'Detail transaksi').replace(/"/g,'');
      var bar=document.createElement('div'); bar.className='fc-dshow-bar';
      bar.innerHTML='<label class="fc-dshow-len">Show <select aria-label="Show entries, '+label+'">'+
        [10,25,50,100,150].map(function(n){ return '<option value="'+n+'">'+n+'</option>'; }).join('')+
        '<option value="0">All</option></select> entries</label>'+
        '<label class="fc-dshow-search">Search: <input type="search" aria-label="Search, '+label+'" autocomplete="off"></label>';
      var foot=document.createElement('div'); foot.className='fc-dshow-foot';
      foot.innerHTML='<span class="fc-dshow-info" role="status"></span>'+
        '<nav class="fc-dshow-page" aria-label="Pagination, '+label+'"></nav>';
      wrap.before(bar); wrap.after(foot);
      var sel=bar.querySelector('select'), q=bar.querySelector('input'),
          info=foot.querySelector('.fc-dshow-info'), nav=foot.querySelector('.fc-dshow-page');
      var st={lim:lsGet(),q:'',page:1};
      if([0,10,25,50,100,150].indexOf(st.lim)<0) st.lim=10;
      sel.value=String(st.lim);
      function pages(cur,total){
        if(total<=7){ var out=[]; for(var i=1;i<=total;i++) out.push(i); return out; }
        var o=[1]; if(cur>3) o.push('…');
        for(var k=Math.max(2,cur-1);k<=Math.min(total-1,cur+1);k++) o.push(k);
        if(cur<total-2) o.push('…'); o.push(total); return o;
      }
      function apply(){
        if(!document.contains(table)) return;
        var all=dataRows(table), total=all.length;
        var needle=st.q.trim().toLowerCase().replace(/\s+/g,' ');
        var hit=all.filter(function(tr){
          if(tr.style.display==='none'||tr.classList.contains('hidden')) return false;
          return !needle || tr.textContent.toLowerCase().replace(/\s+/g,' ').indexOf(needle)>=0;
        });
        var lim=st.lim||hit.length||1;
        var pageCount=Math.max(1,Math.ceil(hit.length/lim));
        st.page=Math.min(Math.max(1,st.page),pageCount);
        var a=hit.length?(st.page-1)*lim:0, b=Math.min(hit.length,a+lim);
        var show=hit.slice(a,b);
        all.forEach(function(tr){ tr.hidden=show.indexOf(tr)<0; });
        info.textContent='Showing '+(hit.length?a+1:0)+' to '+b+' of '+hit.length+' entries'+
          (needle&&hit.length!==total?' (filtered from '+total+' total entries)':'');
        nav.innerHTML='<button type="button" data-dshowpage="prev"'+(st.page<=1?' disabled':'')+'>Previous</button>'+
          pages(st.page,pageCount).map(function(x){
            return x==='…'?'<span class="fc-dshow-more">…</span>':
              '<button type="button" data-dshowpage="'+x+'"'+(x===st.page?' class="fc-dshow-on" aria-current="page"':'')+'>'+x+'</button>';
          }).join('')+
          '<button type="button" data-dshowpage="next"'+(st.page>=pageCount?' disabled':'')+'>Next</button>';
        nav.querySelectorAll('[data-dshowpage]').forEach(function(x){
          x.onclick=function(){
            var v=x.dataset.dshowpage;
            st.page=v==='prev'?st.page-1:v==='next'?st.page+1:+v;
            apply(); wrap.scrollTop=0;
          };
        });
      }
      sel.onchange=function(){ st.lim=+sel.value; lsSet(st.lim); st.page=1; apply(); wrap.scrollTop=0; };
      q.oninput=function(){ st.q=q.value; st.page=1; apply(); };
      new MutationObserver(function(){ apply(); }).observe(table,{childList:true,subtree:true});
      apply();
    }
    function applyAll(){
      roots.forEach(function(root){
        root.querySelectorAll('table').forEach(function(table){
          if(!skip(table)) enhance(table);
        });
      });
    }
    function schedule(){ clearTimeout(timer); timer=setTimeout(applyAll,60); }
    roots.forEach(function(root){
      new MutationObserver(schedule).observe(root,{childList:true,subtree:true});
    });
    applyAll();
  });
})();
