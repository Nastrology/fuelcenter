/* FuelCenter theme helper: bottom tab bar for phones. It only CLICKS the existing sidebar buttons / hamburger (no page logic of its own),
   so permissions, login mode filtering and page registration stay exactly as the page decides. Inlined by tools/build_web.py. */
(function(){
  function ready(f){ if(document.readyState!=='loading') f(); else document.addEventListener('DOMContentLoaded',f); }
  ready(function(){
    var app=document.getElementById('app'); if(!app) return;
    var IC={
      dash:'<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>',
      recv:'<svg viewBox="0 0 24 24"><path d="M12 3v12M7 10l5 5 5-5M4 20h16"/></svg>',
      trf:'<svg viewBox="0 0 24 24"><path d="M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4"/></svg>',
      ft:'<svg viewBox="0 0 24 24"><path d="M2 6h12v10H2zM14 9h4l3 3v4h-7"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/></svg>',
      menu:'<svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h16"/></svg>'
    };
    var TABS=[['dash','Dashboard','dash'],['fu-recv','Penerimaan','recv'],['fu-trf','Transfer','trf'],['fu-ft','FT Report','ft'],['','Menu','menu']];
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
      var m=bar.querySelector('[data-t=""]'); m.classList.toggle('on',!any&&!!cur); // "Menu" lights up on pages that have no tab of their own
    }
    bar.addEventListener('click',function(e){
      var b=e.target.closest('button'); if(!b) return; var p=b.getAttribute('data-t');
      if(!p){ var h=document.getElementById('hamBtn'); if(h) h.click(); return; }
      var nb=navBtn(p); if(nb) nb.click();
    });
    var crumb=document.getElementById('crumb');
    if(crumb) new MutationObserver(sync).observe(crumb,{childList:true,subtree:true,characterData:true});
    new MutationObserver(sync).observe(app,{attributes:true,attributeFilter:['class']});
    new MutationObserver(sync).observe(document.getElementById('tabs')||app,{subtree:true,attributes:true,attributeFilter:['class']});
    sync();
  });
})();
