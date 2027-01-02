/* Peta & Status Unit: posisi, status, fuel, dan baterai unit dari OFA, dibaca lewat server
   (/api/ofa/*). Peta digambar sendiri di canvas (tanpa tile luar) dari area dan
   jalan tambang OFA. Refresh otomatis 15 detik, hanya saat halaman ini terlihat. */
var OFA={unit:[],peta:null,petaCoba:0,diambil:0,umur:0,terima:0,galat:'',filter:[],jenis:[],buka:'',urut:'',cari:'',pilih:'',v:null,geser:false,timer:null,req:0,cocok:[]};
var OFA_KLP={READY:{l:'Ready',c:'ok',w:'--ok'},DOWN:{l:'Down',c:'bad',w:'--bad'},TUNDA:{l:'Delay / Idle',c:'warn',w:'--warn'},AKTIF:{l:'Aktif, tanpa status',c:'info',w:'--info'},OFF:{l:'Tidak update',c:'mute',w:'--muted'}};
var OFA_JNS={HD:'HD',HS:'SRT',DT:'DT',DTE:'DT listrik',EX:'Excavator',GD:'Grader',TL:'Tower lamp',DM:'Drill',LM:'Dumping limiter'};
var OFA_CSS='<style>'+
  '.ofa-bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px}'+
  '.ofa-bar input{flex:1 1 180px;max-width:280px;min-width:0;height:40px;padding:0 12px;border:1px solid var(--line-2);border-radius:10px;background:var(--card);color:var(--ink);font:inherit}'+
  '.ofa-dd{position:relative}.ofa-dd>button{height:40px;padding:0 12px;border:1px solid var(--line-2);border-radius:10px;background:var(--card);color:var(--ink);font:inherit;font-weight:600;cursor:pointer;white-space:nowrap}'+
  '.ofa-panel{position:absolute;left:0;top:calc(100% + 6px);z-index:40;min-width:230px;max-height:330px;overflow:auto;background:var(--card);border:1px solid var(--line-2);border-radius:12px;box-shadow:var(--sh-2);padding:6px}'+
  '.ofa-panel label{display:flex;align-items:center;gap:9px;padding:8px 9px;border-radius:8px;cursor:pointer;font-weight:600}.ofa-panel label:hover{background:var(--soft)}'+
  '.ofa-panel input{width:17px;height:17px;accent-color:var(--strong);flex:none}.ofa-panel .n{margin-left:auto;color:var(--muted);font-weight:500}'+
  '#ofaKpi{grid-template-columns:repeat(auto-fit,minmax(160px,1fr))}'+
  '#ofaTbl th .st{border:0;background:none;padding:0;font:inherit;color:inherit;cursor:pointer;min-height:32px;white-space:nowrap}#ofaTbl td small{color:var(--muted);font-weight:400}'+
  '.ofa-map{position:relative;height:min(62vh,620px);min-height:340px;background:var(--soft);overflow:hidden}'+
  '.ofa-map canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:grab;outline-offset:-3px}.ofa-map canvas.gsr{cursor:grabbing}'+
  '.ofa-z{position:absolute;right:12px;top:12px;display:flex;flex-direction:column;gap:6px}.ofa-z button{width:40px;height:40px;border:1px solid var(--line-2);border-radius:10px;background:var(--card);color:var(--ink);font-size:20px;line-height:1;cursor:pointer;display:grid;place-items:center;padding:0}'+
  '.ofa-z svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}'+
  '.ofa-info{position:absolute;left:12px;bottom:12px;width:min(300px,calc(100% - 24px));background:var(--card);border:1px solid var(--line-2);border-radius:12px;padding:12px 14px;box-shadow:var(--sh-2)}'+
  '.ofa-info h4{margin:0 32px 6px 0;font-size:16px;display:flex;gap:8px;align-items:center;flex-wrap:wrap}.ofa-info dl{display:grid;grid-template-columns:auto 1fr;gap:3px 12px;margin:0;font-size:13px}.ofa-info dt{color:var(--muted)}.ofa-info dd{margin:0;overflow-wrap:anywhere}'+
  '.ofa-info .x{position:absolute;right:6px;top:6px;width:34px;height:34px;border:0;background:none;color:var(--muted);font-size:20px;cursor:pointer}'+
  '.ofa-lg{display:flex;gap:6px 16px;flex-wrap:wrap;padding:10px 14px;font-size:12.5px;color:var(--muted);border-top:1px solid var(--line)}.ofa-lg span{display:inline-flex;align-items:center;gap:6px}.ofa-lg svg{width:14px;height:14px}'+
  '#ofaTbl tbody tr{cursor:pointer}#ofaTbl tr.on td{background:var(--acc-bg)!important}#ofaTbl .ub{border:0;background:none;padding:0;font:inherit;font-weight:700;color:inherit;cursor:pointer;min-height:32px;text-align:left}'+
  '@media(max-width:700px){#ofaKpi{grid-template-columns:repeat(2,minmax(0,1fr))}.ofa-map{height:52vh}.ofa-bar input{max-width:none;flex:1 1 150px}.ofa-dd{flex:1 1 150px}.ofa-dd>button{width:100%}}'+
  '</style>';

function ofaApi(path){
  return fetch(path,{headers:{Authorization:'Bearer '+S.token}}).then(function(r){
    return r.json().catch(function(){return {};}).then(function(j){ if(!r.ok) throw new Error(j.error||('HTTP '+r.status)); return j; }); }); }
function ofaBuka(){ return S.page==='fu-peta-hd'; }
function ofaKalimat(s){ s=String(s||'').toLowerCase(); return s?s.charAt(0).toUpperCase()+s.slice(1):''; }
function ofaWaktu(w){
  if(!w) return 'Belum ada data';
  var hari=new Date(Date.now()+8*3600e3).toISOString().slice(0,10), jam=w.slice(11,16);
  if(w.slice(0,10)===hari) return jam;
  return +w.slice(8,10)+' '+['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'][+w.slice(5,7)-1]+(w.slice(0,4)!==hari.slice(0,4)?' '+w.slice(0,4):'')+', '+jam;
}
function ofaChip(u){ var k=OFA_KLP[u.kelompok]; return '<span class="chip '+k.c+'">'+esc(u.kelompok==='TUNDA'?ofaKalimat(u.status):k.l)+'</span>'; }
function ofaJenis(u){ return OFA_JNS[u.jenis]||u.jenis||'-'; }
function ofaPersen(u,k){   // angka lama (mesin mati) ditulis dengan jamnya
  var b=u.bbm; if(!b||b[k]==null) return '-';
  return n0(b[k])+'%'+(ofaUsang(b)?' <small>('+esc(ofaWaktu(b.waktu))+')</small>':''); }
function ofaUsang(b){ return Date.now()+8*3600e3-Date.parse(b.waktu.replace(' ','T')+'Z')>15*60e3; }
function ofaRinci(u){ var r=ofaKalimat(u.rincian);
  if(u.kelompok==='AKTIF') return 'GPS aktif, status tidak dikirim OFA';
  if(u.kelompok!=='OFF') return r||'-';
  return u.waktu?'Terakhir: '+ofaKalimat(u.status||'tanpa status')+(r?', '+r.toLowerCase():''):'Belum mengirim posisi'; }
function ofaJauh(u){ return Math.abs(u.lng-115.62)>.12||Math.abs(u.lat+3.505)>.12; }   // GPS melenceng atau unit di luar tambang
function ofaTempat(u){ return u.lat==null?(u.waktu?'GPS belum dapat posisi':'-'):(u.lokasi||(ofaJauh(u)?'Jauh di luar tambang':'Di jalan / luar area')); }

function pgPetaHd(){
  var el=$('#page'); if(!el) return;
  OFA.v=null; OFA.pilih=''; OFA.geser=false;
  function urut(k,l){ return '<th class="r" data-s="'+k+'" aria-sort="none"><button type="button" class="st">'+l+'<span class="sort-ind" aria-hidden="true"></span></button></th>'; }
  el.innerHTML=OFA_CSS+pageH('Peta & Status Unit','Posisi, status, fuel, dan baterai langsung dari OFA, diperbarui tiap 15 detik','<small class="mu" id="ofaStamp" role="status"></small>')+
    '<div id="ofaGalat"></div><div class="kpis" id="ofaKpi"></div>'+
    '<div class="ofa-bar"><div class="ofa-dd" id="ofaDJ"><button type="button" id="ofaJB" aria-haspopup="true" aria-expanded="false">Jenis: Semua \u25BE</button><div class="ofa-panel" id="ofaJ" role="group" aria-label="Pilih jenis unit" hidden></div></div><div class="ofa-dd" id="ofaDF"><button type="button" id="ofaFB" aria-haspopup="true" aria-expanded="false">Status: Semua \u25BE</button><div class="ofa-panel" id="ofaF" role="group" aria-label="Pilih status unit" hidden></div></div><input type="search" id="ofaQ" placeholder="Cari unit atau lokasi" aria-label="Cari unit atau lokasi" value="'+esc(OFA.cari)+'"></div>'+
    '<div class="card"><div class="ofa-map" id="ofaMap"><canvas id="ofaCv" tabindex="0" role="img" aria-label="Peta posisi unit. Daftar lengkapnya ada di tabel di bawah."></canvas>'+
    '<div class="ofa-z"><button type="button" data-z="1.5" aria-label="Perbesar peta">+</button><button type="button" data-z="0.667" aria-label="Perkecil peta">&minus;</button>'+
    '<button type="button" data-z="0" aria-label="Tampilkan semua unit" title="Tampilkan semua unit"><svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></button></div><div id="ofaInfo" aria-live="polite"></div></div>'+
    '<div class="ofa-lg">'+ofaLegenda()+'</div></div>'+
    '<div class="card tc">'+tcHead('Status unit','<span id="ofaN"></span>')+'<div class="tbl-wrap"><table class="dense" id="ofaTbl"><thead><tr><th>Unit</th><th>Status</th>'+urut('fuel','Fuel')+urut('baterai','Baterai')+'<th>Jenis</th><th>Rincian</th><th>Lokasi</th><th class="r">Kecepatan</th><th>Update terakhir (WITA)</th></tr></thead><tbody><tr><td colspan="9"><div class="empty">Memuat data OFA…</div></td></tr></tbody></table></div><div class="note" id="ofaCat">Fuel dan baterai hanya dikirim OFA untuk SRT, dan diperbarui tiap 1 menit. Klik judul kolom Fuel atau Baterai untuk mengurutkan dari yang terendah.</div></div>';
  $('#ofaQ').oninput=function(){ OFA.cari=this.value; ofaSaring(true); };
  $('#ofaJB').onclick=function(){ ofaBukaPanel(OFA.buka==='jenis'?'':'jenis'); };
  $('#ofaFB').onclick=function(){ ofaBukaPanel(OFA.buka==='status'?'':'status'); };
  $('#ofaJ').onchange=function(e){ ofaCentang('jenis',e.target); };
  $('#ofaF').onchange=function(e){ ofaCentang('filter',e.target); };
  if(!OFA.tutupPasang){ OFA.tutupPasang=1;
    document.addEventListener('click',function(e){ if(ofaBuka()&&OFA.buka&&!e.target.closest('.ofa-dd')) ofaBukaPanel(''); });
    document.addEventListener('keydown',function(e){ if(e.key==='Escape'&&ofaBuka()&&OFA.buka) ofaBukaPanel(''); }); }
  $('#ofaTbl thead').onclick=function(e){ var t=e.target.closest('th[data-s]'); if(!t) return; OFA.urut=OFA.urut===t.dataset.s?'':t.dataset.s; ofaSaring(false); };
  $('#ofaTbl tbody').onclick=function(e){ var tr=e.target.closest('tr[data-u]'); if(tr) ofaPilih(tr.dataset.u,true); };
  ofaPasangPeta();
  if(OFA.unit.length) ofaRender();
  ofaLoad();
  clearInterval(OFA.timer);
  OFA.timer=setInterval(function(){
    if(!ofaBuka()||!document.getElementById('ofaCv')){ clearInterval(OFA.timer); return; }
    if(document.hidden) return;
    ofaStamp(); if(Date.now()-OFA.req>=15e3) ofaLoad();
  },1000);
}
function ofaLoad(){
  OFA.req=Date.now();
  if(!OFA.peta&&Date.now()-OFA.petaCoba>30e3){ OFA.petaCoba=Date.now();
    ofaApi('/api/ofa/peta').then(function(p){ OFA.peta=p; ofaGambar(); }).catch(function(){}); }   // tanpa peta dasar, unit tetap tampil
  return ofaApi('/api/ofa/unit').then(function(d){
    var sama=d.diambil&&d.diambil===OFA.diambil&&OFA.unit.length;
    OFA.unit=d.unit||[]; OFA.umur=d.umur||0; OFA.terima=Date.now(); OFA.galat=''; OFA.diambil=d.diambil||0;
    if(ofaBuka()){ if(sama) ofaStamp(); else ofaRender(); }   // data sama: jangan gambar ulang tabel 734 baris + peta
  }).catch(function(e){ OFA.galat=e.message||'Tidak bisa memuat data.'; if(ofaBuka()) ofaGalat(); });
}
function ofaGalat(){
  var g=$('#ofaGalat'); if(!g) return;
  g.innerHTML=OFA.galat?'<div class="card" role="alert"><div class="note" style="font-size:14px;color:var(--bad)">'+esc(OFA.galat)+(OFA.unit.length?' Yang tampil adalah data terakhir.':'')+'</div></div>':'';
  if(OFA.galat&&!OFA.unit.length){ var b=$('#ofaTbl tbody'); if(b) b.innerHTML='<tr><td colspan="9"><div class="empty">Data unit belum tersedia</div></td></tr>'; }
  ofaStamp();
}
function ofaStamp(){ var s=$('#ofaStamp'); if(!s||!OFA.terima) return;
  var d=Math.round((Date.now()-OFA.terima+OFA.umur)/1000), t=d<60?'Data '+d+' detik lalu':'Data '+Math.floor(d/60)+' menit lalu'; if(s.textContent!==t) s.textContent=t; }
function ofaBukaPanel(k){ OFA.buka=k;
  [['jenis','#ofaJ','#ofaJB'],['status','#ofaF','#ofaFB']].forEach(function(x){ var p=$(x[1]),b=$(x[2]); if(p) p.hidden=OFA.buka!==x[0]; if(b) b.setAttribute('aria-expanded',OFA.buka===x[0]); }); }
function ofaCentang(kunci,cb){ if(!cb||cb.type!=='checkbox') return;
  if(!cb.value) OFA[kunci]=[];
  else if(cb.checked){ if(OFA[kunci].indexOf(cb.value)<0) OFA[kunci].push(cb.value); }
  else OFA[kunci]=OFA[kunci].filter(function(x){return x!==cb.value;});
  OFA.geser=false; ofaRender(true); }
function ofaPanel(id,daftar,terpilih){ var el=$(id); if(!el) return;
  var gulir=el.scrollTop, fokus=document.activeElement&&el.contains(document.activeElement)?document.activeElement.value:null;
  el.innerHTML=daftar.map(function(x){ return '<label><input type="checkbox" value="'+esc(x[0])+'"'+((x[0]?terpilih.indexOf(x[0])>=0:!terpilih.length)?' checked':'')+'>'+esc(x[1])+'<span class="n">'+n0(x[2])+'</span></label>'; }).join('');
  el.scrollTop=gulir;
  if(fokus!=null){ var c=el.querySelector('input[value="'+fokus+'"]'); if(c) c.focus({preventScroll:true}); } }
function ofaLabelFilter(){ var j=$('#ofaJB'),f=$('#ofaFB');
  if(j) j.textContent='Jenis: '+(OFA.jenis.length?OFA.jenis.map(function(k){return OFA_JNS[k]||k;}).join(', '):'Semua')+' \u25BE';
  if(f) f.textContent='Status: '+(OFA.filter.length?OFA.filter.map(function(k){return OFA_KLP[k].l;}).join(', '):'Semua')+' \u25BE'; }
function ofaRender(paskan){
  var h={READY:0,DOWN:0,TUNDA:0,AKTIF:0,OFF:0}, lama=0, per={}, bbm=[];
  OFA.unit.forEach(function(u){ per[u.jenis]=(per[u.jenis]||0)+1; });
  OFA.jenis=OFA.jenis.filter(function(k){return per[k];});
  var a=ofaPilihan(), n=a.length;
  a.forEach(function(u){ h[u.kelompok]++; if(u.kelompok==='OFF'&&u.waktu) lama++; if(u.bbm&&u.bbm.fuel!=null) bbm.push(u); });
  bbm.sort(function(x,y){ return x.bbm.fuel-y.bbm.fuel; });
  ofaPanel('#ofaJ',[['','Semua jenis',OFA.unit.length]].concat(Object.keys(OFA_JNS).concat(Object.keys(per).filter(function(k){return !OFA_JNS[k];})).filter(function(k){return per[k];}).map(function(k){
    return [k,OFA_JNS[k]||k||'Lainnya',per[k]]; })),OFA.jenis);
  $('#ofaKpi').innerHTML=kpiU('Ready',n0(h.READY),'unit','dari '+n0(n)+' '+(OFA.jenis.length?esc(OFA.jenis.map(function(k){return OFA_JNS[k]||k;}).join(', ')):'unit'),'ok')+kpiU('Down',n0(h.DOWN),'unit','breakdown',h.DOWN?'bad':'')+
    kpiU('Delay / Idle',n0(h.TUNDA),'unit','termasuk ganti shift',h.TUNDA?'warn':'')+(h.AKTIF?kpiU('Aktif, tanpa status',n0(h.AKTIF),'unit','GPS baru, status kosong',''):'')+
    kpiU('Tidak update',n0(h.OFF),'unit',n0(lama)+' GPS lama, '+n0(h.OFF-lama)+' tanpa posisi','')+
    (bbm.length?kpiU('Fuel rata-rata SRT',n0(bbm.reduce(function(t,u){return t+u.bbm.fuel;},0)/bbm.length),'%','Terendah '+esc(bbm[0].unit)+', '+n0(bbm[0].bbm.fuel)+'%',''):'');
  ofaPanel('#ofaF',[['','Semua status',n]].concat(Object.keys(OFA_KLP).map(function(k){ return [k,OFA_KLP[k].l,h[k]]; })).filter(function(x){return !x[0]||x[2]||OFA.filter.indexOf(x[0])>=0;}),OFA.filter);
  ofaLabelFilter(); ofaBukaPanel(OFA.buka);
  ofaGalat(); ofaSaring(!!paskan);
}
function ofaPilihan(){ return OFA.jenis.length?OFA.unit.filter(function(u){return OFA.jenis.indexOf(u.jenis)>=0;}):OFA.unit; }
function ofaSaring(paskan){
  var q=OFA.cari.trim().toUpperCase(), b=$('#ofaTbl tbody'); if(!b||!OFA.unit.length) return;
  var semua=ofaPilihan();
  OFA.cocok=semua.filter(function(u){ return (!OFA.filter.length||OFA.filter.indexOf(u.kelompok)>=0)&&(!q||u.unit.toUpperCase().indexOf(q)>=0||String(u.lokasi||'').toUpperCase().indexOf(q)>=0); });
  if(OFA.urut) OFA.cocok.sort(function(x,y){ function v(u){ var a=u.bbm&&u.bbm[OFA.urut]; return a==null?999:a; } return v(x)-v(y)||(x.unit<y.unit?-1:1); });
  [].forEach.call(document.querySelectorAll('#ofaTbl th[data-s]'),function(t){ var on=t.dataset.s===OFA.urut; t.setAttribute('aria-sort',on?'ascending':'none'); t.querySelector('.sort-ind').textContent=on?'\u25B2':''; });
  if(OFA.pilih&&!OFA.cocok.some(function(u){return u.unit===OFA.pilih;})) OFA.pilih='';
  $('#ofaN').textContent=n0(OFA.cocok.length)+' dari '+n0(semua.length)+' unit';
  var fokus=document.activeElement&&b.contains(document.activeElement)?document.activeElement.closest('tr').dataset.u:'';
  b.innerHTML=OFA.cocok.map(function(u){
    return '<tr data-u="'+esc(u.unit)+'"'+(u.unit===OFA.pilih?' class="on"':'')+'><td><button type="button" class="ub">'+esc(u.unit)+'</button></td><td>'+ofaChip(u)+'</td><td class="r">'+ofaPersen(u,'fuel')+'</td><td class="r">'+ofaPersen(u,'baterai')+'</td><td>'+esc(ofaJenis(u))+'</td><td>'+esc(ofaRinci(u))+'</td><td>'+esc(ofaTempat(u))+'</td>'+
      '<td class="r">'+(u.segar&&u.kecepatan!=null?n0(u.kecepatan)+' km/j':'-')+'</td><td>'+esc(ofaWaktu(u.waktu))+'</td></tr>'; }).join('')||
    '<tr><td colspan="9"><div class="empty">Tidak ada unit yang cocok</div></td></tr>';
  if(fokus){ var f=b.querySelector('tr[data-u="'+fokus+'"] .ub'); if(f) f.focus({preventScroll:true}); }
  if(!OFA.v||(paskan&&(q||OFA.filter.length||OFA.jenis.length||!OFA.geser))) ofaPaskan();
  ofaInfo(); ofaGambar();
}
function ofaPilih(unit,kePeta){
  var u=OFA.unit.filter(function(x){return x.unit===unit;})[0]; if(!u) return;
  OFA.pilih=unit;
  [].forEach.call(document.querySelectorAll('#ofaTbl tr[data-u]'),function(tr){ tr.classList.toggle('on',tr.dataset.u===unit); });
  if(kePeta){
    if(u.lat!=null){ if(!OFA.v) ofaPaskan(); var p=ofaXY(u.lng,u.lat); OFA.v={x:p[0],y:p[1],s:Math.max(OFA.v?OFA.v.s:0,6e4)}; OFA.geser=true; }
    else toast(unit+' belum mengirim posisi, jadi tidak ada di peta.');
    var m=$('#ofaMap'), r=m.getBoundingClientRect(); if(u.lat!=null&&(r.top<60||r.bottom>innerHeight)) m.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  }
  ofaInfo(); ofaGambar();
}
function ofaInfo(){
  var el=$('#ofaInfo'); if(!el) return;
  var u=OFA.pilih&&OFA.unit.filter(function(x){return x.unit===OFA.pilih;})[0];
  var h=!u?'':'<div class="ofa-info"><button type="button" class="x" aria-label="Tutup info unit">&times;</button><h4>'+esc(u.unit)+' '+ofaChip(u)+'</h4><dl><dt>Jenis</dt><dd>'+esc(ofaJenis(u)+(u.model?', '+u.model:''))+'</dd>'+
    (u.bbm?'<dt>Fuel</dt><dd>'+ofaPersen(u,'fuel')+(u.bbm.laju&&!ofaUsang(u.bbm)?', pakai '+n0(u.bbm.laju)+' liter/jam':'')+'</dd><dt>Baterai</dt><dd>'+ofaPersen(u,'baterai')+'</dd>':'')+'<dt>Rincian</dt><dd>'+esc(ofaRinci(u))+'</dd><dt>Lokasi</dt><dd>'+esc(ofaTempat(u))+'</dd>'+
    (u.segar&&u.kecepatan!=null?'<dt>Kecepatan</dt><dd>'+n0(u.kecepatan)+' km/j</dd>':'')+'<dt>Update</dt><dd>'+esc(ofaWaktu(u.waktu))+'</dd></dl></div>';
  if(el._h===h) return; el._h=h; el.innerHTML=h;
  var x=el.querySelector('.x'); if(x) x.onclick=function(){ OFA.pilih=''; [].forEach.call(document.querySelectorAll('#ofaTbl tr.on'),function(t){t.classList.remove('on');}); ofaInfo(); ofaGambar(); };
}

/* ---------- peta ---------- */
var OFA_COS=Math.cos(3.5*Math.PI/180);
function ofaXY(lng,lat){ return [(lng-115.62)*OFA_COS,-(lat+3.505)]; }
function ofaLayar(p,W,H){ var v=OFA.v; return [(p[0]-v.x)*v.s+W/2,(p[1]-v.y)*v.s+H/2]; }
function ofaUkuran(){ var c=$('#ofaCv'); return c?[c.clientWidth,c.clientHeight]:[0,0]; }
function ofaPaskan(){
  var w=ofaUkuran(), ada=OFA.cocok.filter(function(u){return u.lat!=null&&(u.segar||OFA.cocok.length<9);}), a=ada.filter(function(u){return !ofaJauh(u);}); if(!a.length) a=ada; if(!w[0]||!a.length) return;
  var x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
  a.forEach(function(u){ var p=ofaXY(u.lng,u.lat); x0=Math.min(x0,p[0]);x1=Math.max(x1,p[0]);y0=Math.min(y0,p[1]);y1=Math.max(y1,p[1]); });
  OFA.v={x:(x0+x1)/2,y:(y0+y1)/2,s:Math.min(6e4,(w[0]-70)/Math.max(x1-x0,1e-6),(w[1]-70)/Math.max(y1-y0,1e-6))}; OFA.geser=false;
}
function ofaZoom(f,cx,cy){
  if(!OFA.v) return; var w=ofaUkuran(), v=OFA.v, s=Math.max(2e3,Math.min(1.5e6,v.s*f)); if(cx==null){cx=w[0]/2;cy=w[1]/2;}
  v.x+=(cx-w[0]/2)*(1/v.s-1/s); v.y+=(cy-w[1]/2)*(1/v.s-1/s); v.s=s; OFA.geser=true; ofaGambar();
}
function ofaBentuk(c,k,r){   // bentuk berbeda tiap status, supaya tidak bergantung warna saja
  c.beginPath();
  if(k==='READY'){ c.moveTo(0,-r*1.25); c.lineTo(r*.95,r); c.lineTo(0,r*.5); c.lineTo(-r*.95,r); }
  else if(k==='DOWN') c.rect(-r*.85,-r*.85,r*1.7,r*1.7);
  else if(k==='TUNDA'){ c.moveTo(0,-r*1.15); c.lineTo(r*1.15,0); c.lineTo(0,r*1.15); c.lineTo(-r*1.15,0); }
  else c.arc(0,0,r*(k==='AKTIF'?.7:.8),0,7);
  c.closePath();
}
function ofaLegenda(){
  var g={READY:'<path d="M7 1l5 11-5-3-5 3z" fill="var(--ok)"/>',DOWN:'<rect x="2" y="2" width="10" height="10" fill="var(--bad)"/>',TUNDA:'<path d="M7 1l6 6-6 6-6-6z" fill="var(--warn)"/>',AKTIF:'<circle cx="7" cy="7" r="5" fill="var(--info)"/>',OFF:'<circle cx="7" cy="7" r="4.5" fill="none" stroke="var(--muted)" stroke-width="2"/>'};
  return Object.keys(g).map(function(k){ return '<span><svg viewBox="0 0 14 14" aria-hidden="true">'+g[k]+'</svg>'+OFA_KLP[k].l+(k==='READY'?' (menunjuk arah jalan)':'')+'</span>'; }).join('');
}
function ofaGambar(){
  if(OFA.raf) return; OFA.raf=requestAnimationFrame(function(){ OFA.raf=0; ofaLukis(); }); }
function ofaLukis(){
  var cv=$('#ofaCv'); if(!cv||!OFA.v) return;
  var W=cv.clientWidth,H=cv.clientHeight,d=window.devicePixelRatio||1; if(!W) return;
  if(cv.width!==Math.round(W*d)||cv.height!==Math.round(H*d)){ cv.width=Math.round(W*d); cv.height=Math.round(H*d); }
  var c=cv.getContext('2d'), st=getComputedStyle(cv), w=function(n){ return st.getPropertyValue(n).trim(); }, font=st.fontFamily, s=OFA.v.s, kotak=[];
  var warna={ink:w('--ink'),mu:w('--muted'),bg:w('--soft'),kartu:w('--card'),garis:w('--line-2')};
  c.setTransform(d,0,0,d,0,0); c.clearRect(0,0,W,H); c.lineJoin=c.lineCap='round';
  function jalur(r){ c.beginPath(); r.forEach(function(q,i){ var p=ofaLayar(ofaXY(q[0],q[1]),W,H); if(i) c.lineTo(p[0],p[1]); else c.moveTo(p[0],p[1]); }); }
  function bebas(x,y,l,t){ if(kotak.some(function(k){return x<k[0]+k[2]&&k[0]<x+l&&y<k[1]+k[3]&&k[1]<y+t;})) return false; kotak.push([x,y,l,t]); return true; }
  function tulis(t,x,y,isi){ c.lineWidth=3.5; c.strokeStyle=warna.bg; c.strokeText(t,x,y); c.fillStyle=isi; c.fillText(t,x,y); }
  var label=[];
  if(OFA.peta){
    OFA.peta.area.forEach(function(a){ jalur(a.ring); c.closePath();
      var front=a.jenis==='FRONT', servis=a.jenis==='WORKSHOP';
      c.globalAlpha=front?.16:servis?.16:.09; c.fillStyle=front?w('--acc'):servis?w('--info'):warna.mu; c.fill();
      c.globalAlpha=.4; c.lineWidth=1; c.strokeStyle=c.fillStyle; c.stroke(); c.globalAlpha=1;
      var x0=1e9,x1=-1e9,y0=1e9,y1=-1e9; a.ring.forEach(function(q){ var p=ofaLayar(ofaXY(q[0],q[1]),W,H); x0=Math.min(x0,p[0]);x1=Math.max(x1,p[0]);y0=Math.min(y0,p[1]);y1=Math.max(y1,p[1]); });
      if(x1>0&&x0<W&&y1>0&&y0<H) label.push([a.nama,(x0+x1)/2,(y0+y1)/2,x1-x0,front||servis]);
    });
    c.strokeStyle=warna.garis; c.lineWidth=Math.max(1.5,Math.min(9,s*1.6e-4)); OFA.peta.jalan.forEach(function(r){ jalur(r); c.stroke(); });
  }
  var r=Math.max(6,Math.min(11,4+s/2.2e4)), urut={OFF:0,AKTIF:1,READY:2,TUNDA:3,DOWN:4};
  var titik=OFA.cocok.filter(function(u){return u.lat!=null;}).sort(function(a,b){ return (a.unit===OFA.pilih)-(b.unit===OFA.pilih)||urut[a.kelompok]-urut[b.kelompok]; })
    .map(function(u){ var p=ofaLayar(ofaXY(u.lng,u.lat),W,H); return {u:u,x:p[0],y:p[1]}; });
  OFA.titik=titik=titik.filter(function(t){ return t.x>-20&&t.x<W+20&&t.y>-20&&t.y<H+20; });
  titik.forEach(function(t){ var k=t.u.kelompok, pilih=t.u.unit===OFA.pilih, isi=w(OFA_KLP[k].w);
    c.save(); c.translate(t.x,t.y);
    if(pilih){ c.beginPath(); c.arc(0,0,r+8,0,7); c.lineWidth=2.5; c.strokeStyle=warna.ink; c.stroke(); }
    if(k==='READY') c.rotate((t.u.arah||0)*Math.PI/180);
    ofaBentuk(c,k,r);
    if(k==='OFF'){ c.fillStyle=warna.kartu; c.fill(); c.lineWidth=2; c.strokeStyle=isi; c.stroke(); }
    else { c.lineWidth=2.5; c.strokeStyle=warna.kartu; c.stroke(); c.fillStyle=isi; c.fill(); }
    c.restore();
    if(s>=4.5e4||titik.length<=25||pilih) kotak.push([t.x-r,t.y-r,r*2,r*2]);
  });
  c.textBaseline='middle'; c.textAlign='left'; c.font='600 11.5px '+font;
  if(s>=4.5e4||titik.length<=25||OFA.pilih) titik.slice().reverse().forEach(function(t){
    if(s<4.5e4&&titik.length>25&&t.u.unit!==OFA.pilih) return;
    var l=c.measureText(t.u.unit).width; if(bebas(t.x+r+4,t.y-7,l,14)) tulis(t.u.unit,t.x+r+4,t.y,warna.ink); });
  c.textAlign='center'; c.font='500 11px '+font;
  label.sort(function(a,b){ return b[4]-a[4]||b[3]-a[3]; }).forEach(function(a){ var l=c.measureText(a[0]).width; if(l>Math.max(a[3]*1.25,a[4]?46:0)) return;
    if(bebas(a[1]-l/2-3,a[2]-7,l+6,14)) tulis(a[0],a[1],a[2],warna.mu); });
  // skala jarak
  var m=[50,100,200,500,1000,2000,5000].filter(function(x){return x/111320*s>=55;})[0]||5000, pj=m/111320*s, y=H-14, x=W-14-pj;
  c.strokeStyle=warna.ink; c.lineWidth=2; c.beginPath(); c.moveTo(x,y-5); c.lineTo(x,y); c.lineTo(x+pj,y); c.lineTo(x+pj,y-5); c.stroke(); tulis(m<1000?m+' m':m/1000+' km',x+pj/2,y-12,warna.ink);
}
function ofaPasangPeta(){
  var cv=$('#ofaCv'), jari={}, awal=null, jauh=0;
  function pos(e){ var b=cv.getBoundingClientRect(); return [e.clientX-b.left,e.clientY-b.top]; }
  function dua(){ var k=Object.keys(jari); return k.length>1?[jari[k[0]],jari[k[1]]]:null; }
  cv.onpointerdown=function(e){ cv.setPointerCapture(e.pointerId); jari[e.pointerId]=pos(e); jauh=Object.keys(jari).length>1?99:0; awal=pos(e); cv.classList.add('gsr'); };
  cv.onpointermove=function(e){ var l=jari[e.pointerId]; if(!l||!OFA.v) return; var p=pos(e), s=dua();
    if(s){ var a=Math.hypot(s[0][0]-s[1][0],s[0][1]-s[1][1]); jari[e.pointerId]=p; s=dua(); var b=Math.hypot(s[0][0]-s[1][0],s[0][1]-s[1][1]); if(a>5) ofaZoom(b/a,(s[0][0]+s[1][0])/2,(s[0][1]+s[1][1])/2); return; }
    jauh=Math.max(jauh,Math.hypot(p[0]-awal[0],p[1]-awal[1])); jari[e.pointerId]=p; if(jauh<5) return;
    OFA.v.x-=(p[0]-l[0])/OFA.v.s; OFA.v.y-=(p[1]-l[1])/OFA.v.s; OFA.geser=true; ofaGambar(); };
  cv.onpointerup=cv.onpointercancel=function(e){ delete jari[e.pointerId]; cv.classList.remove('gsr'); if(e.type!=='pointerup'||jauh>=5) return;
    var p=pos(e), t=null, j=22; (OFA.titik||[]).forEach(function(x){ var q=Math.hypot(x.x-p[0],x.y-p[1]); if(q<=j){ j=q; t=x; } }); if(t) ofaPilih(t.u.unit,false); };
  cv.addEventListener('wheel',function(e){ e.preventDefault(); var p=pos(e); ofaZoom(Math.exp(-Math.max(-120,Math.min(120,e.deltaY))*.0022),p[0],p[1]); },{passive:false});
  cv.onkeydown=function(e){ var g={ArrowLeft:[-60,0],ArrowRight:[60,0],ArrowUp:[0,-60],ArrowDown:[0,60]}[e.key];
    if(g&&OFA.v){ OFA.v.x+=g[0]/OFA.v.s; OFA.v.y+=g[1]/OFA.v.s; OFA.geser=true; ofaGambar(); e.preventDefault(); }
    else if(e.key==='+'||e.key==='=') ofaZoom(1.5); else if(e.key==='-') ofaZoom(.667); };
  $('#ofaMap .ofa-z').onclick=function(e){ var b=e.target.closest('button'); if(!b) return; if(+b.dataset.z) ofaZoom(+b.dataset.z); else { ofaPaskan(); ofaGambar(); } };
  if(window.ResizeObserver) new ResizeObserver(function(){ if(!OFA.geser) ofaPaskan(); ofaGambar(); }).observe(cv);
  if(!OFA.tema&&window.MutationObserver){ OFA.tema=new MutationObserver(ofaGambar); OFA.tema.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']}); }
}
