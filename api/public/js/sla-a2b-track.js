/* SLA: data portal ppa-bib dibandingkan Master Unit; ACH OTIF by type, trend,
   detail unit card. Target 99% dan 6 type mengikuti Data Studio. */
var SLA_CAT_TITLES={'fu-sla-a2b-track':'SLA A2B Track','fu-sla-a2b-wheel':'SLA A2B Wheel','fu-sla-a2s':'SLA A2S','fu-sla-non-a2b':'SLA Non A2B'};
var SLA_CAT_API={'fu-sla-a2b-track':'a2b-track','fu-sla-a2b-wheel':'a2b-wheel','fu-sla-a2s':'a2s','fu-sla-non-a2b':'non-a2b'};
var SLA_A2B_ALL={};
function slaCatState(page){
  if(!SLA_A2B_ALL[page]) SLA_A2B_ALL[page]={month:'',from:'',to:'',type:'',owner:'',shift:'',q:'',data:null,seq:0,showAll:false,dq:'',dstatus:'',dsort:'ach-asc',trend:'all',txCache:{}};
  return SLA_A2B_ALL[page];
}
var SLA_A2B=slaCatState('fu-sla-a2b-track');
var SLA_CAT_PAGE='fu-sla-a2b-track';
function slaA2bApi(path){
  return fetch(path,{headers:{Authorization:'Bearer '+S.token}}).then(function(r){
    return r.json().catch(function(){return {};}).then(function(j){
      if(!r.ok) throw new Error(j.error||('HTTP '+r.status));
      return j;
    });
  });
}
function slaA2bPct(v){ return v==null?'–':Number(v).toFixed(2).replace('.',',')+'%'; }
function slaA2bMonth(v){
  var n=['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
  return n[+v.slice(5,7)-1]+' '+v.slice(0,4);
}
function slaA2bNum(v,dec){ return v==null?'–':Number(v).toLocaleString('id-ID',{minimumFractionDigits:dec||0,maximumFractionDigits:dec==null?2:dec}); }
function slaA2bHmText(h){
  if(!h||h.hmPerLiter==null) return 'HM belum cukup';
  return slaA2bNum(h.hmPerLiter,4)+' HM/L · '+slaA2bNum(h.literPerHm,2)+' L/HM';
}
function slaA2bHmBasis(h){
  if(!h||h.hmPerLiter==null) return 'Butuh minimal 2 bacaan HM naik valid'+(h&&h.bacaanHm?' · bacaan HM '+n0(h.bacaanHm):'');
  return 'ΔHM '+slaA2bNum(h.deltaHm,1)+' · '+n0(h.literTerhitung)+' L terhitung · '+n0(h.interval)+' interval'+(h.hmAwal!=null?' · HM '+n0(h.hmAwal)+' → '+n0(h.hmAkhir):'');
}
function slaA2bDateText(d){
  if(!d) return '–';
  var n=['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
  return (+d.slice(8,10))+' '+n[+d.slice(5,7)-1]+' '+d.slice(0,4);
}
function slaA2bPeriodText(d){
  var p=d&&d.period;
  if(!p) return slaA2bMonth(d.month);
  if(!p.rentang) return slaA2bMonth(p.month);
  return slaA2bDateText(p.from)+' – '+slaA2bDateText(p.to);
}
function slaA2bStyle(){
  if(document.getElementById('slaA2bStyle')) return;
  var s=document.createElement('style'); s.id='slaA2bStyle';
  s.textContent=[
    '.sa2b-filter{display:grid;grid-template-columns:repeat(5,minmax(130px,1fr));gap:12px;margin-bottom:16px}',
    '.sa2b-filter label{display:grid;gap:6px;font-size:11px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}',
    '.sa2b-filter select,.sa2b-filter input{min-height:40px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:var(--ink);padding:0 11px;font:inherit;letter-spacing:0;text-transform:none}',
    '.sa2b-kpis{display:grid;grid-template-columns:repeat(5,1fr);gap:14px;margin-bottom:22px}',
    '.sa2b-kpi,.sa2b-card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:17px;box-shadow:0 1px 2px rgba(15,23,42,.04)}',
    '.sa2b-kpi small,.sa2b-card small{display:block;color:var(--muted);font-size:11px;font-weight:800;letter-spacing:.06em;text-transform:uppercase}',
    '.sa2b-kpi b{display:block;font-size:29px;line-height:1.15;margin:7px 0 3px;color:var(--ink)}',
    '.sa2b-kpi span,.sa2b-muted{color:var(--muted);font-size:13px}',
    '.sa2b-head{display:flex;justify-content:space-between;align-items:end;gap:14px;margin:22px 0 12px}',
    '.sa2b-head h3{margin:0;font-size:20px;color:var(--ink)}.sa2b-head p{margin:3px 0 0;color:var(--muted);font-size:13px}',
    '.sa2b-types,.sa2b-detail{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}',
    '.sa2b-ach{font-size:34px;font-weight:850;line-height:1.1;margin:9px 0 12px;color:#1e40af}',
    '.sa2b-bar{position:relative;height:10px;border-radius:99px;background:var(--soft-2,#e2e8f0);margin:10px 0 12px}',
    '.sa2b-bar i{display:block;height:100%;border-radius:99px;background:#1e40af;max-width:100%}',
    '.sa2b-bar:after{content:"";position:absolute;left:99%;top:-4px;width:3px;height:18px;border-radius:3px;background:#d97706}',
    '.sa2b-row{display:flex;justify-content:space-between;gap:12px;color:var(--muted);font-size:13px;margin-top:5px}.sa2b-row b{color:var(--ink)}',
    '.sa2b-trends{display:grid;grid-template-columns:1fr 1fr;gap:14px}',
    '.sa2b-chart{width:100%;height:auto;display:block;margin-top:8px}',
    '.sa2b-unit{font-size:20px;font-weight:850;color:var(--ink);margin:4px 0}',
    '.sa2b-status{float:right;border-radius:99px;padding:4px 9px;font-size:11px;font-weight:800;background:var(--ok-bg,#dcfce7);color:var(--ok,#15803d)}',
    '.sa2b-status.bad{background:var(--bad-bg,#fee2e2);color:var(--bad,#dc2626)}.sa2b-status.mute{background:var(--soft-2,#e2e8f0);color:var(--muted)}',
    '.sa2b-dfilter{display:grid;grid-template-columns:2fr 1fr 1fr auto;gap:12px;align-items:end;margin:0 0 14px}',
    '.sa2b-dfilter label{display:grid;gap:6px;font-size:11px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}',
    '.sa2b-dfilter select,.sa2b-dfilter input{min-height:40px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:var(--ink);padding:0 11px;font:inherit;letter-spacing:0;text-transform:none}',
    '.sa2b-period{display:flex;align-items:center;gap:6px;min-height:40px}',
    '.sa2b-period button{border:1px solid var(--line);border-radius:10px;background:var(--card);color:var(--ink);min-height:40px;cursor:pointer;font:inherit}',
    '.sa2b-period .sa2b-arrow{min-width:36px;font-size:18px;font-weight:850}',
    '.sa2b-period .sa2b-calbtn{flex:1;font-size:17px;font-weight:850;letter-spacing:0;text-transform:none;padding:0 10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.sa2b-calwrap{position:relative}',
    '.sa2b-cal{position:absolute;z-index:60;top:calc(100% + 8px);left:0;width:min(340px,92vw);background:var(--card);border:1px solid var(--line);border-radius:14px;box-shadow:0 18px 44px rgba(15,23,42,.25);padding:14px;color:var(--ink)}',
    '.sa2b-cal-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px}',
    '.sa2b-cal-head b{font-size:16px}.sa2b-cal-head button{border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:9px;min-width:34px;height:34px;cursor:pointer;font-size:16px}',
    '.sa2b-cal-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;text-align:center}',
    '.sa2b-cal-grid small{color:var(--muted);font-weight:800;padding:4px 0}',
    '.sa2b-cal-day{border:0;background:transparent;color:var(--ink);border-radius:9px;min-height:36px;cursor:pointer;font:inherit}',
    '.sa2b-cal-day:hover{background:var(--soft,#eff6ff)}.sa2b-cal-day.out{opacity:.35}',
    '.sa2b-cal-day.inrange{background:#dbeafe}.sa2b-cal-day.sel{background:#1e40af;color:#fff;font-weight:850}',
    '.sa2b-cal-foot{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}',
    '.sa2b-pager{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:10px 0}',
    '.sa2b-pager label{display:flex;align-items:center;gap:7px;color:var(--muted);font-size:13px}',
    '.sa2b-pager select{min-height:36px;border:1px solid var(--line);border-radius:9px;background:var(--card);color:var(--ink);padding:0 8px;font:inherit}',
    '.sa2b-pager .spacer{flex:1}',
    '.sa2b-seg{display:flex;gap:6px;flex-wrap:wrap}',
    '.sa2b-seg button{border:1px solid var(--line);background:var(--card);color:var(--muted);border-radius:99px;padding:8px 14px;cursor:pointer;font:inherit;font-weight:800}',
    '.sa2b-seg button.on{background:#1e40af;border-color:#1e40af;color:#fff}',
    '.sa2b-trends.one{grid-template-columns:1fr}',
    '.sa2b-note{margin-top:18px;border:1px solid var(--line);border-radius:14px;padding:14px 16px;background:var(--soft,#eff6ff);color:var(--muted);font-size:13px;line-height:1.55}',
    '.sa2b-click{cursor:pointer;transition:border-color .15s,box-shadow .15s,transform .15s}.sa2b-click:hover,.sa2b-click:focus-visible{border-color:#1e40af;box-shadow:0 6px 18px rgba(30,64,175,.14);outline:none;transform:translateY(-1px)}',
    '.sa2b-hint{margin-top:12px;color:#1e40af;font-size:12px;font-weight:800}',
    '.sa2b-modal-bg{position:fixed;inset:0;z-index:1200;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:18px}',
    '.sa2b-modal{background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:16px;width:min(980px,100%);max-height:min(88vh,900px);display:flex;flex-direction:column;box-shadow:0 24px 60px rgba(15,23,42,.35)}',
    '.sa2b-modal-head{display:flex;justify-content:space-between;align-items:start;gap:16px;padding:18px 20px 12px;border-bottom:1px solid var(--line)}',
    '.sa2b-modal-head h3{margin:0;font-size:22px}.sa2b-modal-head p{margin:4px 0 0;color:var(--muted);font-size:13px}',
    '.sa2b-close{border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:10px;min-width:38px;height:38px;font-size:20px;cursor:pointer}',
    '.sa2b-modal-body{overflow:auto;padding:16px 20px 20px}',
    '.sa2b-last{border:1px solid var(--line);border-radius:12px;padding:13px 15px;background:var(--soft,#eff6ff);margin-bottom:16px}',
    '.sa2b-tablewrap{overflow:auto;max-height:52vh;border:1px solid var(--line);border-radius:12px}',
    '.sa2b-table{width:100%;border-collapse:collapse;font-size:13px;white-space:nowrap}',
    '.sa2b-table th{position:sticky;top:0;background:#1e40af;color:#fff;text-align:left;padding:10px 11px;z-index:1}',
    '.sa2b-table td{padding:9px 11px;border-top:1px solid var(--line);vertical-align:top}',
    '.sa2b-table tbody tr.sa2b-click:hover{background:var(--soft,#eff6ff)}',
    '.sa2b-bad{color:var(--bad,#dc2626);font-weight:800}.sa2b-ok{color:var(--ok,#15803d);font-weight:800}',
    '@media(max-width:720px){.sa2b-modal-bg{padding:8px}.sa2b-modal{max-height:94vh}.sa2b-modal-head,.sa2b-modal-body{padding-left:14px;padding-right:14px}}',
    '@media(max-width:1100px){.sa2b-kpis{grid-template-columns:repeat(3,1fr)}.sa2b-types,.sa2b-detail{grid-template-columns:repeat(2,1fr)}.sa2b-filter{grid-template-columns:repeat(3,1fr)}}',
    '@media(max-width:720px){.sa2b-kpis,.sa2b-types,.sa2b-detail,.sa2b-trends,.sa2b-filter,.sa2b-dfilter{grid-template-columns:1fr}.sa2b-head{align-items:start;flex-direction:column}}'
  ].join('');
  document.head.appendChild(s);
}
function slaA2bChart(rows,label){
  var vals=rows.filter(function(x){return x.ach!=null;});
  if(!vals.length) return '<div class="empty">Belum ada refuelling pada periode ini.</div>';
  var W=640,H=230,L=48,R=18,T=24,B=42,gw=W-L-R,gh=H-T-B,min=95,max=100;
  var x=function(i){return L+(rows.length===1?gw/2:gw*i/(rows.length-1));};
  var y=function(v){return T+(max-Math.max(min,Math.min(max,v)))/(max-min)*gh;};
  var grid=[95,96,97,98,99,100].map(function(v){
    return '<line x1="'+L+'" x2="'+(W-R)+'" y1="'+y(v)+'" y2="'+y(v)+'" stroke="currentColor" opacity="'+(v===99?0:0.12)+'"/>'+
      '<text x="'+(L-8)+'" y="'+(y(v)+4)+'" text-anchor="end" font-size="11" fill="currentColor" opacity=".62">'+v+'</text>';
  }).join('');
  var pts=rows.map(function(r,i){return r.ach==null?null:x(i).toFixed(1)+','+y(r.ach).toFixed(1);}).filter(Boolean).join(' ');
  var dots=rows.map(function(r,i){
    if(r.ach==null) return '';
    return '<circle cx="'+x(i)+'" cy="'+y(r.ach)+'" r="4" fill="var(--card)" stroke="#1e40af" stroke-width="3"><title>'+esc(r.key)+': '+slaA2bPct(r.ach)+' · '+n0(r.otif)+'/'+n0(r.total)+'</title></circle>';
  }).join('');
  var step=Math.max(1,Math.ceil(rows.length/8));
  var labels=rows.map(function(r,i){
    if(i%step&&i!==rows.length-1) return '';
    var t=label==='daily'?r.key.slice(8,10):label==='weekly'?r.key.slice(8,10)+'/'+r.key.slice(5,7):label==='monthly'?r.key.slice(5,7)+'/'+r.key.slice(2,4):r.key;
    return '<text x="'+x(i)+'" y="'+(H-14)+'" text-anchor="middle" font-size="11" fill="currentColor" opacity=".62">'+esc(t)+'</text>';
  }).join('');
  var last=vals[vals.length-1];
  return '<svg class="sa2b-chart" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Trend ACH OTIF '+label+'">'+grid+
    '<line x1="'+L+'" x2="'+(W-R)+'" y1="'+y(99)+'" y2="'+y(99)+'" stroke="#d97706" stroke-width="2" stroke-dasharray="7 6"/>'+
    '<polyline points="'+pts+'" fill="none" stroke="#1e40af" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>'+dots+labels+
    '<text x="'+L+'" y="'+(H-1)+'" font-size="12" font-weight="800" fill="#1e40af">Terakhir '+slaA2bPct(last.ach)+'</text></svg>';
}

function slaA2bTxText(t){
  if(!t) return 'Belum ada refuelling periode ini';
  return t.tanggal+' · Shift '+(t.shift===''||t.shift==null?'–':t.shift)+(t.jam?' · '+String(t.jam).slice(0,5):' · jam kosong')+
    ' · '+n0(t.volume)+' L'+(t.ft?' · '+t.ft:'')+(t.lokasi?' · '+t.lokasi:'');
}
function slaA2bTypeLastText(t){
  if(!t) return '–';
  var shift=String(t.shift==null?'':t.shift).trim();
  return t.tanggal+' · '+(shift==='1'||shift==='2'?shift:'–')+' · '+n0(t.volume)+' L'+(t.ft?' · '+t.ft:' · –');
}
function slaA2bCloseModal(){
  var m=document.getElementById('sa2bModalBg'); if(m) m.remove();
}
function slaA2bModal(title,sub,body){
  slaA2bCloseModal();
  var bg=document.createElement('div');
  bg.id='sa2bModalBg'; bg.className='sa2b-modal-bg';
  bg.innerHTML='<div class="sa2b-modal" role="dialog" aria-modal="true" aria-label="'+esc(title)+'">'+
    '<div class="sa2b-modal-head"><div><h3>'+esc(title)+'</h3><p>'+esc(sub)+'</p></div>'+
    '<button type="button" class="sa2b-close" id="sa2bClose" aria-label="Tutup">×</button></div>'+
    '<div class="sa2b-modal-body">'+body+'</div></div>';
  document.body.appendChild(bg);
  bg.addEventListener('click',function(e){ if(e.target===bg) slaA2bCloseModal(); });
  document.getElementById('sa2bClose').onclick=slaA2bCloseModal;
  if(!window.__sa2bEsc){
    window.__sa2bEsc=true;
    document.addEventListener('keydown',function(e){ if(e.key==='Escape') slaA2bCloseModal(); });
  }
  return bg;
}
function slaA2bTxTable(rows){
  if(!rows.length) return '<div class="empty">Tidak ada transaksi pada periode/filter ini.</div>';
  return '<div class="sa2b-tablewrap"><table class="sa2b-table"><thead><tr><th>Tanggal</th><th>Shift</th><th>Jam</th><th>Liter</th><th>HM</th><th>FT</th><th>Lokasi</th><th>Status</th></tr></thead><tbody>'+
    rows.map(function(t){
      return '<tr><td><b>'+esc(t.tanggal)+'</b>'+(t.id?'<br><span class="sa2b-muted">'+esc(t.id)+'</span>':'')+'</td>'+
        '<td>'+esc(t.shift===''||t.shift==null?'–':t.shift)+'</td><td>'+esc(t.jam?String(t.jam).slice(0,5):'–')+'</td>'+
        '<td>'+n0(t.volume)+'</td><td>'+(t.hm==null?'–':n0(t.hm))+'</td><td>'+esc(t.ft||'–')+'</td><td>'+esc(t.lokasi||'–')+'</td>'+
        '<td class="'+(t.otif?'sa2b-ok':'sa2b-bad')+'">'+esc(t.otif?'OTIF':((t.alasan||[]).join(', ')||'Tidak OTIF'))+'</td></tr>';
    }).join('')+'</tbody></table></div>';
}
function slaA2bOpenUnit(u){
  if(!u) return;
  var d=SLA_A2B.data||{};
  var rows=u.transaksiBawahTarget||[];
  var last='<div class="sa2b-last"><small>REFUELLING TERAKHIR</small><div style="font-size:17px;font-weight:850;margin-top:4px">'+esc(slaA2bTxText(u.terakhir))+'</div>'+
    (u.terakhir&&u.terakhir.hm!=null?'<div class="sa2b-muted">HM '+n0(u.terakhir.hm)+'</div>':'')+'</div>';
  var hmBox='<div class="sa2b-last"><small>PERBANDINGAN HM / LITER</small><div style="font-size:20px;font-weight:850;margin-top:4px">'+esc(slaA2bHmText(u.hmLiter))+'</div>'+
    '<div class="sa2b-muted">'+esc(slaA2bHmBasis(u.hmLiter))+'</div></div>';
  var below;
  if(!rows.length){
    below='<div class="empty">Tidak ada transaksi di bawah target pada periode/filter ini. Semua '+n0(u.total)+' refuelling OTIF.</div>';
  }else{
    below='<div class="sa2b-tablewrap"><table class="sa2b-table"><thead><tr><th>Tanggal</th><th>Shift</th><th>Jam</th><th>Liter</th><th>HM</th><th>FT</th><th>Lokasi</th><th>Alasan di bawah target</th></tr></thead><tbody>'+
      rows.map(function(t){
        return '<tr><td><b>'+esc(t.tanggal)+'</b>'+(t.id?'<br><span class="sa2b-muted">'+esc(t.id)+'</span>':'')+'</td>'+
          '<td>'+esc(t.shift===''||t.shift==null?'–':t.shift)+'</td><td>'+esc(t.jam?String(t.jam).slice(0,5):'–')+'</td>'+
          '<td>'+n0(t.volume)+'</td><td>'+(t.hm==null?'–':n0(t.hm))+'</td><td>'+esc(t.ft||'–')+'</td><td>'+esc(t.lokasi||'–')+'</td>'+
          '<td class="sa2b-bad">'+esc((t.alasan||[]).join(', ')||'Tidak OTIF')+'</td></tr>';
      }).join('')+'</tbody></table></div>';
  }
  var bg=slaA2bModal(u.unit+' — Detail Transaksi',
    u.type+' · '+(u.owner||'-')+' · ACH '+slaA2bPct(u.ach)+' dari target 99% · '+n0(u.otif)+'/'+n0(u.total)+' OTIF · '+esc(slaA2bPeriodText(d)),
    last+hmBox+
    '<h3 style="margin:0 0 4px">Transaksi terakhir</h3><div id="sa2bLastTx"><div class="empty">Memuat transaksi terakhir…</div></div>'+
    '<h3 style="margin:18px 0 10px">Transaksi di bawah target ('+n0(rows.length)+')</h3>'+below+
    '<div class="sa2b-note">HM/liter dihitung dari kenaikan HM antar pengisian valid pada periode terpilih. Di bawah target = transaksi terhitung yang tidak OTIF: shift kosong/tidak valid atau jam kosong. Volume 0 koreksi portal tidak dihitung.</div>');
  var page=SLA_CAT_PAGE, st=SLA_A2B;
  var qs=new URLSearchParams();
  qs.set('cat',SLA_CAT_API[page]); qs.set('unit',u.unit);
  if(st.from&&st.to){ qs.set('from',st.from); qs.set('to',st.to); }
  else if(d.period){ qs.set('from',d.period.from); qs.set('to',d.period.to); }
  else if(st.month) qs.set('month',st.month);
  if(st.shift) qs.set('shift',st.shift);
  var key=page+'|'+qs.toString();
  var renderTx=function(payload){
    var box=bg.querySelector('#sa2bLastTx'); if(!box) return;
    var all=(payload&&payload.transaksi)||[];
    var show=10, pg=1;
    var draw=function(){
      var total=all.length;
      var pages=show==='all'?1:Math.max(1,Math.ceil(total/show));
      if(pg>pages) pg=pages;
      var start=show==='all'?0:(pg-1)*show;
      var slice=show==='all'?all:all.slice(start,start+show);
      var end=start+slice.length;
      box.innerHTML='<div class="sa2b-pager"><label>Show <select id="sa2bShowTx">'+
        [10,25,50,100,150].map(function(n){return '<option value="'+n+'"'+(show===n?' selected':'')+'>'+n+'</option>';}).join('')+
        '<option value="all"'+(show==='all'?' selected':'')+'>Semua</option></select> entries</label>'+
        '<span class="sa2b-muted">Showing '+(total?start+1:0)+' to '+end+' of '+n0(total)+' entries</span><span class="spacer"></span>'+
        '<button type="button" class="btn ghost" id="sa2bTxPrev" '+(pg<=1?'disabled':'')+'>Previous</button>'+
        '<b>'+pg+' / '+pages+'</b>'+
        '<button type="button" class="btn ghost" id="sa2bTxNext" '+(pg>=pages?'disabled':'')+'>Next</button></div>'+
        slaA2bTxTable(slice);
      box.querySelector('#sa2bShowTx').onchange=function(){ show=this.value==='all'?'all':+this.value; pg=1; draw(); };
      var prev=box.querySelector('#sa2bTxPrev'), next=box.querySelector('#sa2bTxNext');
      if(prev) prev.onclick=function(){ if(pg>1){pg--;draw();} };
      if(next) next.onclick=function(){ if(pg<pages){pg++;draw();} };
    };
    draw();
  };
  if(st.txCache&&st.txCache[key]){ renderTx(st.txCache[key]); return; }
  slaA2bApi('/api/reports/sla/kategori/unit?'+qs.toString()).then(function(payload){
    if(!st.txCache) st.txCache={};
    st.txCache[key]=payload;
    renderTx(payload);
  }).catch(function(e){
    var box=bg.querySelector('#sa2bLastTx');
    if(box) box.innerHTML='<div class="empty">Gagal memuat transaksi terakhir: '+esc(e.message||e)+'</div>';
  });
}
function slaA2bOpenType(t){
  if(!t) return;
  var units=t.units||[];
  var body='<div class="sa2b-tablewrap" style="max-height:62vh"><table class="sa2b-table"><thead><tr><th>Unit</th><th>ACH</th><th>Refuelling</th><th>Tidak OTIF</th><th>HM/Liter</th><th>Refuelling terakhir</th><th>Status</th></tr></thead><tbody>'+
    units.map(function(u,i){
      return '<tr class="sa2b-click" data-sa2b-type-unit="'+i+'" tabindex="0" title="Klik untuk detail transaksi"><td><b>'+esc(u.unit)+'</b><br><span class="sa2b-muted">'+esc(u.owner||'-')+'</span></td>'+
        '<td><b>'+slaA2bPct(u.ach)+'</b></td><td>'+n0(u.total)+'</td><td>'+n0(u.tidakOtif)+'</td>'+
        '<td><b>'+esc(slaA2bHmText(u.hmLiter))+'</b><br><span class="sa2b-muted">'+esc(slaA2bHmBasis(u.hmLiter))+'</span></td>'+
        '<td>'+esc(slaA2bTxText(u.terakhir))+'</td>'+
        '<td class="'+(u.ach!=null&&u.ach>=99?'sa2b-ok':'sa2b-bad')+'">'+esc(u.status)+'</td></tr>';
    }).join('')+'</tbody></table></div>'+
    '';
  var bg=slaA2bModal(t.type+' — Unit & Refuelling Terakhir',
    'ACH '+slaA2bPct(t.ach)+' dari target 99% · '+n0(t.populasi)+' unit · '+n0(t.total)+' refuelling · urut ACH terendah',body);
  bg.querySelectorAll('[data-sa2b-type-unit]').forEach(function(row){
    var open=function(){ slaA2bOpenUnit(units[+row.getAttribute('data-sa2b-type-unit')]); };
    row.onclick=open;
    row.onkeydown=function(e){ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); open(); } };
  });
}

function slaA2bIso(y,m,d){ return y+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0'); }
function slaA2bAddMonthsDate(date,n){
  var y=+date.slice(0,4), m=+date.slice(5,7)-1+n, d=+date.slice(8,10);
  var first=new Date(Date.UTC(y,m,1));
  var last=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
  return slaA2bIso(first.getUTCFullYear(),first.getUTCMonth()+1,Math.min(d,last));
}
function slaA2bShiftPeriod(n){
  var d=SLA_A2B.data, p=d&&d.period;
  if(!p) return;
  if(!p.rentang){
    var m=slaA2bAddMonthsDate(p.from,n).slice(0,7);
    SLA_A2B.month=m; SLA_A2B.from=''; SLA_A2B.to='';
  }else{
    SLA_A2B.from=slaA2bAddMonthsDate(p.from,n);
    SLA_A2B.to=slaA2bAddMonthsDate(p.to,n);
    SLA_A2B.month=SLA_A2B.to.slice(0,7);
  }
  SLA_A2B.txCache={}; slaA2bLoad();
}
function slaA2bCloseCalendar(){
  var h=document.getElementById('sa2bCalHost'); if(h) h.innerHTML='';
  SLA_A2B._calOpen=false;
}
function slaA2bToggleCalendar(){
  if(SLA_A2B._calOpen){ slaA2bCloseCalendar(); return; }
  var d=SLA_A2B.data, p=(d&&d.period)||{from:SLA_A2B.month+'-01',to:SLA_A2B.month+'-01'};
  SLA_A2B._calMonth=p.from.slice(0,7);
  SLA_A2B._calFrom=p.from; SLA_A2B._calTo=p.to; SLA_A2B._calPick=0;
  SLA_A2B._calOpen=true;
  slaA2bRenderCalendar();
  if(!window.__sa2bCalOutside){
    window.__sa2bCalOutside=true;
    document.addEventListener('click',function(e){
      var host=document.getElementById('sa2bCalHost');
      if(host&&host.innerHTML&&!host.contains(e.target)&&e.target.id!=='sa2bPeriodBtn') slaA2bCloseCalendar();
    });
  }
}
function slaA2bRenderCalendar(){
  var host=document.getElementById('sa2bCalHost'); if(!host) return;
  var ym=SLA_A2B._calMonth, y=+ym.slice(0,4), m=+ym.slice(5,7);
  var first=new Date(Date.UTC(y,m-1,1));
  var startOffset=(first.getUTCDay()+6)%7;
  var daysInMonth=new Date(Date.UTC(y,m,0)).getUTCDate();
  var cells='';
  ['Sen','Sel','Rab','Kam','Jum','Sab','Min'].forEach(function(x){ cells+='<small>'+x+'</small>'; });
  for(var i=0;i<42;i++){
    var dayNum=i-startOffset+1;
    var dt=new Date(Date.UTC(y,m-1,dayNum));
    var iso=slaA2bIso(dt.getUTCFullYear(),dt.getUTCMonth()+1,dt.getUTCDate());
    var out=dt.getUTCMonth()!==m-1;
    var sel=iso===SLA_A2B._calFrom||iso===SLA_A2B._calTo;
    var inr=SLA_A2B._calFrom&&SLA_A2B._calTo&&iso>SLA_A2B._calFrom&&iso<SLA_A2B._calTo;
    cells+='<button type="button" class="sa2b-cal-day'+(out?' out':'')+(inr?' inrange':'')+(sel?' sel':'')+'" data-sa2b-day="'+iso+'">'+dt.getUTCDate()+'</button>';
  }
  host.innerHTML='<div class="sa2b-cal" role="dialog" aria-label="Kalender periode SLA">'+
    '<div class="sa2b-cal-head"><button type="button" id="sa2bCalPrev" aria-label="Bulan sebelumnya">‹</button><b>'+esc(slaA2bMonth(ym))+'</b><button type="button" id="sa2bCalNext" aria-label="Bulan berikutnya">›</button></div>'+
    '<div class="sa2b-muted" style="margin-bottom:8px">Klik tanggal dari, lalu tanggal sampai.<br><b>'+esc(slaA2bDateText(SLA_A2B._calFrom))+' – '+esc(slaA2bDateText(SLA_A2B._calTo))+'</b></div>'+
    '<div class="sa2b-cal-grid">'+cells+'</div>'+
    '<div class="sa2b-cal-foot"><button type="button" class="btn" id="sa2bCalApply">Pakai periode ini</button>'+
    '<button type="button" class="btn ghost" id="sa2bCalFullMonth">Bulan penuh</button>'+
    '<button type="button" class="btn ghost" id="sa2bCalClose">Tutup</button></div></div>';
  host.querySelector('#sa2bCalPrev').onclick=function(e){ e.stopPropagation(); SLA_A2B._calMonth=slaA2bAddMonthsDate(ym+'-01',-1).slice(0,7); slaA2bRenderCalendar(); };
  host.querySelector('#sa2bCalNext').onclick=function(e){ e.stopPropagation(); SLA_A2B._calMonth=slaA2bAddMonthsDate(ym+'-01',1).slice(0,7); slaA2bRenderCalendar(); };
  host.querySelector('#sa2bCalClose').onclick=function(e){ e.stopPropagation(); slaA2bCloseCalendar(); };
  host.querySelector('#sa2bCalFullMonth').onclick=function(e){
    e.stopPropagation();
    SLA_A2B.month=ym; SLA_A2B.from=''; SLA_A2B.to=''; SLA_A2B.txCache={};
    slaA2bCloseCalendar(); slaA2bLoad();
  };
  host.querySelector('#sa2bCalApply').onclick=function(e){
    e.stopPropagation();
    var from=SLA_A2B._calFrom, to=SLA_A2B._calTo;
    if(from>to){ var t=from; from=to; to=t; }
    SLA_A2B.from=from; SLA_A2B.to=to; SLA_A2B.month=to.slice(0,7); SLA_A2B.txCache={};
    slaA2bCloseCalendar(); slaA2bLoad();
  };
  host.querySelectorAll('[data-sa2b-day]').forEach(function(btn){
    btn.onclick=function(e){
      e.stopPropagation();
      var iso=btn.getAttribute('data-sa2b-day');
      if(!SLA_A2B._calPick){ SLA_A2B._calFrom=iso; SLA_A2B._calTo=iso; SLA_A2B._calPick=1; }
      else{
        if(iso<SLA_A2B._calFrom){ SLA_A2B._calTo=SLA_A2B._calFrom; SLA_A2B._calFrom=iso; }
        else SLA_A2B._calTo=iso;
        SLA_A2B._calPick=0;
      }
      SLA_A2B._calMonth=iso.slice(0,7);
      slaA2bRenderCalendar();
    };
  });
}
function pgSlaA2bTrack(){ pgSlaKategoriOtif('fu-sla-a2b-track'); }
function pgSlaKategoriOtif(page){
  slaA2bStyle();
  SLA_CAT_PAGE=page; SLA_A2B=slaCatState(page); slaA2bCloseModal();
  var el=$('#page'); el.onclick=null;
  el.innerHTML=pageH(SLA_CAT_TITLES[page],'Achievement OTIF refuelling per type, tren periode, dan detail unit. Target 99%.','')+
    '<div id="slaA2bBody"><div class="empty">Memuat…</div></div>';
  slaA2bLoad();
}
function slaA2bLoad(){
  var seq=++SLA_A2B.seq;
  var qs=new URLSearchParams();
  if(SLA_A2B.from&&SLA_A2B.to){ qs.set('from',SLA_A2B.from); qs.set('to',SLA_A2B.to); }
  else if(SLA_A2B.month) qs.set('month',SLA_A2B.month);
  if(SLA_A2B.type) qs.set('type',SLA_A2B.type);
  if(SLA_A2B.owner) qs.set('owner',SLA_A2B.owner);
  if(SLA_A2B.shift) qs.set('shift',SLA_A2B.shift);
  if(SLA_A2B.q) qs.set('q',SLA_A2B.q);
  var page=SLA_CAT_PAGE,st=SLA_A2B;
  slaA2bApi('/api/reports/sla/kategori?cat='+SLA_CAT_API[page]+(qs.toString()?'&'+qs.toString():'')).then(function(d){
    if(seq!==st.seq||S.page!==page) return;
    st.data=d; st.month=d.month; if(d.period){st.from=d.period.from;st.to=d.period.to;} SLA_A2B=st;
    slaA2bRender();
  }).catch(function(e){
    var b=$('#slaA2bBody');
    if(b&&seq===st.seq) b.innerHTML='<div class="empty">Gagal memuat '+esc(SLA_CAT_TITLES[page])+': '+esc(e.message||e)+'</div>';
  });
}
function slaA2bRender(){
  var d=SLA_A2B.data,b=$('#slaA2bBody'); if(!d||!b) return; slaA2bCloseModal();
  var s=d.summary;
  var monthOpts=d.months.slice().reverse().map(function(m){
    return '<option value="'+m+'"'+(m===d.month?' selected':'')+'>'+slaA2bMonth(m)+'</option>';
  }).join('');
  var typeOpts='<option value="">Semua type</option>'+d.types.map(function(t){
    return '<option'+(SLA_A2B.type===t?' selected':'')+'>'+esc(t)+'</option>';
  }).join('');
  var ownerOpts='<option value="">Semua vendor</option>'+d.owners.map(function(o){
    return '<option'+(SLA_A2B.owner===o?' selected':'')+'>'+esc(o)+'</option>';
  }).join('');
  var filters='<div class="sa2b-filter">'+
    '<label>Periode<span class="sa2b-calwrap"><span class="sa2b-period">'+
    '<button type="button" class="sa2b-arrow" id="sa2bPrevPeriod" aria-label="Periode sebelumnya">‹</button>'+
    '<button type="button" class="sa2b-calbtn" id="sa2bPeriodBtn" title="Klik untuk membuka kalender">📅 '+esc(slaA2bPeriodText(d))+' ▾</button>'+
    '<button type="button" class="sa2b-arrow" id="sa2bNextPeriod" aria-label="Periode berikutnya">›</button></span>'+
    '<span id="sa2bCalHost"></span></span></label>'+
    '<label>Type<select id="sa2bType">'+typeOpts+'</select></label>'+
    '<label>Vendor<select id="sa2bOwner">'+ownerOpts+'</select></label>'+
    '<label>Shift<select id="sa2bShift"><option value="">Semua shift</option><option value="1"'+(SLA_A2B.shift==='1'?' selected':'')+'>Shift 1</option><option value="2"'+(SLA_A2B.shift==='2'?' selected':'')+'>Shift 2</option></select></label>'+
    '<label>Cari unit<input id="sa2bQ" placeholder="Kode unit…" value="'+esc(SLA_A2B.q)+'"></label></div>';
  var kpis='<div class="sa2b-kpis">'+
    '<div class="sa2b-kpi"><small>ACH OTIF</small><b>'+slaA2bPct(s.ach)+'</b><span>Target 99%</span></div>'+
    '<div class="sa2b-kpi"><small>On Time</small><b>'+slaA2bPct(s.onTimePct)+'</b><span>'+n0(s.onTime)+' refuelling</span></div>'+
    '<div class="sa2b-kpi"><small>In Full</small><b>'+slaA2bPct(s.inFullPct)+'</b><span>'+n0(s.inFull)+' refuelling</span></div>'+
    '<div class="sa2b-kpi"><small>Refuelling</small><b>'+n0(s.total)+'</b><span>'+n0(s.populasi)+' unit · '+n0(s.typeUnit)+' type</span></div>'+
    '<div class="sa2b-kpi"><small>Tidak OTIF</small><b>'+n0(s.tidakOtif)+'</b><span>'+n0(s.liter)+' liter</span></div></div>'+
    '<div class="sa2b-note" style="margin:0 0 6px"><b>Perbandingan HM/liter periode ini:</b> '+esc(slaA2bHmText(s.hmLiter))+' · '+esc(slaA2bHmBasis(s.hmLiter))+(s.hmLiter&&s.hmLiter.unitTerhitung?' · '+n0(s.hmLiter.unitTerhitung)+' unit terhitung':'')+'</div>';
  var types='<div class="sa2b-head"><div><h3>ACH OTIF Refuelling by Type</h3></div><span class="sa2b-muted">'+esc(slaA2bPeriodText(d))+'</span></div>'+
    '<div class="sa2b-types">'+d.byType.map(function(t,ti){
      var lastUnit=(t.units||[]).filter(function(u){return u.terakhir;}).sort(function(a,b){
        return (b.terakhir.tanggal+' '+(b.terakhir.jam||'')).localeCompare(a.terakhir.tanggal+' '+(a.terakhir.jam||''));
      })[0];
      return '<div class="sa2b-card sa2b-click" data-sa2b-type="'+ti+'" role="button" tabindex="0" title="Klik untuk unit dan refuelling terakhir"><small>'+esc(t.type)+'</small><div class="sa2b-ach">'+slaA2bPct(t.ach)+'</div>'+
        '<div class="sa2b-bar"><i style="width:'+Math.min(100,t.ach||0)+'%"></i></div>'+
        '<div class="sa2b-row"><span>Populasi</span><b>'+n0(t.populasi)+' unit</b></div>'+
        '<div class="sa2b-row"><span>Refuelling</span><b>'+n0(t.total)+'</b></div>'+
        '<div class="sa2b-row"><span>OTIF</span><b>'+n0(t.otif)+' / '+n0(t.total)+'</b></div>'+
        '<div class="sa2b-row"><span>Tidak OTIF</span><b>'+n0(t.tidakOtif)+'</b></div>'+
        '<div class="sa2b-row"><span>Target</span><b>99%</b></div>'+
        '<div class="sa2b-row"><span>HM/Liter</span><b>'+esc(slaA2bHmText(t.hmLiter))+'</b></div>'+
        '<div class="sa2b-row"><span>Basis HM</span><b>'+esc(slaA2bHmBasis(t.hmLiter))+'</b></div>'+
        '<div class="sa2b-row"><span>Refuelling terakhir</span><b>'+esc(lastUnit?slaA2bTypeLastText(lastUnit.terakhir):'–')+'</b></div>'+
        '</div>';
    }).join('')+'</div>';
  var trendCard=function(title,sub,rows,key){
    return '<div class="sa2b-card"><div class="sa2b-row" style="margin:0"><b style="font-size:17px">'+title+'</b><span>'+sub+'</span></div>'+slaA2bChart(rows,key)+'</div>';
  };
  var trendDefs=[
    ['daily','Daily (%)',slaA2bPeriodText(d),d.trends.daily],
    ['weekly','Weekly (%)','12 minggu terakhir',d.trends.weekly],
    ['monthly','Monthly (%)','12 bulan terakhir',d.trends.monthly],
    ['yearly','Yearly (%)','Per tahun',d.trends.yearly]
  ];
  var trendSel=SLA_A2B.trend||'all';
  var trendShown=trendSel==='all'?trendDefs:trendDefs.filter(function(x){return x[0]===trendSel;});
  var trends='<div class="sa2b-head"><div><h3>Trend ACH OTIF</h3><p>Garis putus-putus kuning = target 99%</p></div>'+
    '<div class="sa2b-seg" id="sa2bTrendFilter" role="group" aria-label="Filter trend SLA">'+
    [['all','Semua'],['daily','Daily'],['weekly','Weekly'],['monthly','Monthly'],['yearly','Yearly']].map(function(x){
      return '<button type="button" data-sa2b-trend="'+x[0]+'" class="'+(trendSel===x[0]?'on':'')+'" aria-pressed="'+(trendSel===x[0])+'">'+x[1]+'</button>';
    }).join('')+'</div></div>'+
    '<div class="sa2b-trends'+(trendShown.length===1?' one':'')+'">'+
    trendShown.map(function(x){return trendCard(x[1],x[2],x[3],x[0]);}).join('')+'</div>';
  var dq=(SLA_A2B.dq||'').trim().toLowerCase();
  var filteredUnits=d.detail.filter(function(u){
    if(dq&&((u.unit+' '+(u.type||'')+' '+(u.owner||'')+' '+(u.namaPortal||'')).toLowerCase().indexOf(dq)<0)) return false;
    if(SLA_A2B.dstatus==='bawah'&&!(u.ach!=null&&u.ach<99)) return false;
    if(SLA_A2B.dstatus==='capai'&&!(u.ach!=null&&u.ach>=99)) return false;
    if(SLA_A2B.dstatus==='belum'&&u.ach!=null) return false;
    if(SLA_A2B.dstatus==='tidak-otif'&&!(u.tidakOtif>0)) return false;
    return true;
  });
  if(SLA_A2B.dsort==='ach-desc') filteredUnits=filteredUnits.slice().sort(function(a,b){return (b.ach==null?-1:b.ach)-(a.ach==null?-1:a.ach);});
  else if(SLA_A2B.dsort==='total-desc') filteredUnits=filteredUnits.slice().sort(function(a,b){return b.total-a.total;});
  else if(SLA_A2B.dsort==='hm-asc') filteredUnits=filteredUnits.slice().sort(function(a,b){var x=a.hmLiter&&a.hmLiter.literPerHm,y=b.hmLiter&&b.hmLiter.literPerHm;return (x==null)-(y==null)||(x||0)-(y||0);});
  else if(SLA_A2B.dsort==='hm-desc') filteredUnits=filteredUnits.slice().sort(function(a,b){var x=a.hmLiter&&a.hmLiter.literPerHm,y=b.hmLiter&&b.hmLiter.literPerHm;return (x==null)-(y==null)||(y||0)-(x||0);});
  else if(SLA_A2B.dsort==='last-desc') filteredUnits=filteredUnits.slice().sort(function(a,b){
    var x=a.terakhir?a.terakhir.tanggal+' '+(a.terakhir.jam||''):''; var y=b.terakhir?b.terakhir.tanggal+' '+(b.terakhir.jam||''):'';
    return y.localeCompare(x);
  });
  var shownUnits=SLA_A2B.showAll?filteredUnits:filteredUnits.slice(0,120);
  SLA_A2B._shownUnits=shownUnits;
  var dfilter='<div class="sa2b-dfilter">'+
    '<label>Search Detail Unit<input id="sa2bDQ" placeholder="Unit, type, vendor…" value="'+esc(SLA_A2B.dq||'')+'"></label>'+
    '<label>Status target<select id="sa2bDStatus"><option value="">Semua status</option>'+
    '<option value="bawah"'+(SLA_A2B.dstatus==='bawah'?' selected':'')+'>Di bawah target (&lt;99%)</option>'+
    '<option value="capai"'+(SLA_A2B.dstatus==='capai'?' selected':'')+'>Capai target (≥99%)</option>'+
    '<option value="tidak-otif"'+(SLA_A2B.dstatus==='tidak-otif'?' selected':'')+'>Ada tidak OTIF</option>'+
    '<option value="belum"'+(SLA_A2B.dstatus==='belum'?' selected':'')+'>Belum refuelling</option></select></label>'+
    '<label>Urutkan<select id="sa2bDSort">'+
    '<option value="ach-asc"'+(SLA_A2B.dsort==='ach-asc'?' selected':'')+'>ACH terendah</option>'+
    '<option value="ach-desc"'+(SLA_A2B.dsort==='ach-desc'?' selected':'')+'>ACH tertinggi</option>'+
    '<option value="total-desc"'+(SLA_A2B.dsort==='total-desc'?' selected':'')+'>Refuelling terbanyak</option>'+
    '<option value="last-desc"'+(SLA_A2B.dsort==='last-desc'?' selected':'')+'>Refuelling terakhir</option>'+
    '<option value="hm-asc"'+(SLA_A2B.dsort==='hm-asc'?' selected':'')+'>Liter/HM terendah</option>'+
    '<option value="hm-desc"'+(SLA_A2B.dsort==='hm-desc'?' selected':'')+'>Liter/HM tertinggi</option></select></label>'+
    '<button type="button" class="btn ghost" id="sa2bDReset">Reset</button></div>';
  var detail='<div class="sa2b-head"><div><h3>Detail Unit</h3><p>Card per unit</p></div><span class="sa2b-muted">Menampilkan '+n0(shownUnits.length)+' dari '+n0(filteredUnits.length)+' unit hasil filter · total '+n0(d.detail.length)+' unit</span></div>'+dfilter+
    (shownUnits.length?'<div class="sa2b-detail">'+shownUnits.map(function(u,ui){
      var cls=u.ach==null?' mute':u.ach>=99?'':' bad';
      var last=u.terakhir?('Terakhir '+u.terakhir.tanggal+' · Shift '+u.terakhir.shift+(u.terakhir.jam?' · '+String(u.terakhir.jam).slice(0,5):'')):'Belum ada refuelling periode ini';
      return '<div class="sa2b-card sa2b-click" data-sa2b-unit="'+ui+'" role="button" tabindex="0" title="Klik untuk detail transaksi"><span class="sa2b-status'+cls+'">'+esc(u.status)+'</span><small>'+esc(u.type)+' · '+esc(u.owner||'-')+'</small>'+
        '<div class="sa2b-unit">'+esc(u.unit)+'</div><div class="sa2b-ach">'+slaA2bPct(u.ach)+'</div>'+
        '<div class="sa2b-bar"><i style="width:'+Math.min(100,u.ach||0)+'%"></i></div>'+
        '<div class="sa2b-row"><span>Di portal</span><b>'+(u.adaDiPortal==null?'–':u.adaDiPortal?('Ada'+(u.namaPortal&&u.namaPortal!==u.unit?' · '+esc(u.namaPortal):'')):'Tidak ada')+'</b></div>'+
        '<div class="sa2b-row"><span>On Time</span><b>'+slaA2bPct(u.onTimePct)+'</b></div>'+
        '<div class="sa2b-row"><span>In Full</span><b>'+slaA2bPct(u.inFullPct)+'</b></div>'+
        '<div class="sa2b-row"><span>Refuelling</span><b>'+n0(u.total)+' · '+n0(u.liter)+' L</b></div>'+
        '<div class="sa2b-row"><span>Tidak OTIF</span><b>'+n0(u.tidakOtif)+' transaksi</b></div>'+
        '<div class="sa2b-row"><span>HM/Liter</span><b>'+esc(slaA2bHmText(u.hmLiter))+'</b></div>'+
        '<div class="sa2b-row"><span>Basis HM</span><b>'+esc(slaA2bHmBasis(u.hmLiter))+'</b></div>'+
        '<div class="sa2b-row"><span>'+esc(last)+'</span></div>'+
        '</div>';
    }).join('')+'</div>':'<div class="empty">Tidak ada unit sesuai search/filter Detail Unit.</div>')+(!SLA_A2B.showAll&&filteredUnits.length>120?'<div style="margin-top:14px"><button type="button" class="btn ghost" id="sa2bShowAll">Tampil semua '+n0(filteredUnits.length)+' unit hasil filter</button> <span class="sa2b-muted">120 card pertama ditampilkan dulu.</span></div>':'');
  b.innerHTML=filters+kpis+types+trends+detail+
    '<div class="sa2b-note"><b>Definisi:</b> '+esc(d.definition)+'</div>';
  b.querySelectorAll('[data-sa2b-trend]').forEach(function(btn){
    btn.onclick=function(){ SLA_A2B.trend=btn.getAttribute('data-sa2b-trend'); slaA2bRender(); };
  });
  var sa=$('#sa2bShowAll'); if(sa) sa.onclick=function(){SLA_A2B.showAll=true;slaA2bRender();};
  var dqt=null;
  $('#sa2bDQ').oninput=function(){
    var v=this.value,pos=this.selectionStart;
    clearTimeout(dqt);
    dqt=setTimeout(function(){
      SLA_A2B.dq=v; SLA_A2B.showAll=false; slaA2bRender();
      var x=$('#sa2bDQ'); if(x){x.focus(); x.setSelectionRange(pos,pos);}
    },200);
  };
  $('#sa2bDStatus').onchange=function(){SLA_A2B.dstatus=this.value;SLA_A2B.showAll=false;slaA2bRender();};
  $('#sa2bDSort').onchange=function(){SLA_A2B.dsort=this.value;SLA_A2B.showAll=false;slaA2bRender();};
  $('#sa2bDReset').onclick=function(){SLA_A2B.dq='';SLA_A2B.dstatus='';SLA_A2B.dsort='ach-asc';SLA_A2B.showAll=false;slaA2bRender();};
  b.querySelectorAll('[data-sa2b-type]').forEach(function(card){
    var open=function(){ slaA2bOpenType(d.byType[+card.getAttribute('data-sa2b-type')]); };
    card.onclick=open;
    card.onkeydown=function(e){ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); open(); } };
  });
  b.querySelectorAll('[data-sa2b-unit]').forEach(function(card){
    var open=function(){ slaA2bOpenUnit(SLA_A2B._shownUnits[+card.getAttribute('data-sa2b-unit')]); };
    card.onclick=open;
    card.onkeydown=function(e){ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); open(); } };
  });
  $('#sa2bPeriodBtn').onclick=function(e){ e.stopPropagation(); slaA2bToggleCalendar(); };
  $('#sa2bPrevPeriod').onclick=function(){ slaA2bShiftPeriod(-1); };
  $('#sa2bNextPeriod').onclick=function(){ slaA2bShiftPeriod(1); };
  $('#sa2bType').onchange=function(){SLA_A2B.type=this.value;slaA2bLoad();};
  $('#sa2bOwner').onchange=function(){SLA_A2B.owner=this.value;slaA2bLoad();};
  $('#sa2bShift').onchange=function(){SLA_A2B.shift=this.value;slaA2bLoad();};
  var qt=null;
  $('#sa2bQ').oninput=function(){
    var v=this.value,pos=this.selectionStart;
    clearTimeout(qt);
    qt=setTimeout(function(){
      SLA_A2B.q=v;
      slaA2bLoad();
      setTimeout(function(){var x=$('#sa2bQ');if(x){x.focus();x.setSelectionRange(pos,pos);}},450);
    },350);
  };
}
/* SLA Sarana tetap memakai pgSlaKategori lama. */
(function(){
  var lama=pgSlaKategori;
  pgSlaKategori=function(cat){
    if(SLA_CAT_TITLES[cat]) return pgSlaKategoriOtif(cat);
    return lama(cat);
  };
})();
