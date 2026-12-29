/* Discrepancy & ITO: laporan discrepancy + hitungan stok per hari, patokan Excel closing stock.
   Server (/api/reports/discrepancy) memberi hitungan per shift; persen, minggu, MTD dan ITO dihitung di sini.
   Kop dan footer hanya ada di hasil "Ambil gambar", halaman web tanpa kop. */
var DI={bulan:'',data:null,hari:0,shift:0,tab:'disc',minggu:0,mode:0,buka:0,url:''};
var DI_T={daily:0.000025,weekly:0.000375,mtd:0.0015,cover:2.3,ito:2.3,pakai:680000};
var DI_BLN=['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
function diN(x,d){ var s=Math.abs(x).toFixed(d||0).split('.'), b=s[0].replace(/\B(?=(\d{3})+(?!\d))/g,'.')+(s[1]?','+s[1]:''); return (x<0&&/[1-9]/.test(b)?'\u2212':'')+b; }
function diP(x,d){ return diN(x*100,d===undefined?4:d)+'%'; }
function diSum(a,f){ return a.reduce(function(t,r){return t+(r[f]||0);},0); }
function diMinggu(h){ return Math.min(4,Math.floor((h-1)/7)); }
function diBulan(b){ return DI_BLN[Number(b.slice(5,7))-1]+' '+b.slice(0,4); }
function diTgl(h){ return h+' '+diBulan(DI.bulan); }

/** Baris server jadi baris siap pakai: hari, persen selisih dan ITO sampai shift itu. */
function diBaris(rows){
  var gi=0;
  return rows.map(function(r,i){ gi+=r.keluar; var pakai=gi/((i+1)/2);
    return Object.assign({},r,{h:Number(r.d.slice(8,10)),p:r.dev===null||!r.aktual?0:r.dev/r.aktual,ito:pakai>0?r.akhir/pakai:0,pakai:pakai}); });
}
/** Semua angka laporan untuk satu tanggal + shift. Shift 2 = gabungan sehari (Daily GR, GI dan discrepancy). */
function diHitung(data,h,s){
  var semua=diBaris(data.rows), R=semua.filter(function(r){return r.h<h||(r.h===h&&r.s<=s);});
  if(!R.length) return null;
  var z=R[R.length-1], w=diMinggu(h), dy=R.filter(function(r){return r.h===h;}), wk=R.filter(function(r){return diMinggu(r.h)===w;});
  var blok=function(a,t){ var p=diSum(a,'p'); return {p:p,q:diSum(a,'dev'),t:t,tl:t*z.aktual,ok:Math.abs(p)<=t}; };
  var akhirBln=new Date(Date.UTC(Number(data.month.slice(0,4)),Number(data.month.slice(5,7)),0)).getUTCDate();
  return {h:h,s:s,w:w,cover:z.aktual/DI_T.pakai,aktual:z.aktual,adm:z.akhir,gain:z.aktual-z.akhir,ytd:z.aktual?(z.aktual-z.akhir)/z.aktual:0,ito:z.ito,pakai:z.pakai,
    awal:data.awal,gr:{m:diSum(R,'masuk'),d:diSum(dy,'masuk'),w:diSum(wk,'masuk')},gi:{m:diSum(R,'keluar'),d:diSum(dy,'keluar'),w:diSum(wk,'keluar')},
    ba:{m:diSum(R,'ba'),d:diSum(dy,'ba')},daily:blok(dy,DI_T.daily),weekly:blok(wk,DI_T.weekly),mtd:blok(R,DI_T.mtd),
    lblDaily:'Tanggal '+h+(s===1?', Shift 1':', Shift 1 + 2'),lblWeekly:'Minggu '+(w+1)+', tanggal '+(w*7+1)+'\u2013'+(w===4?akhirBln:w*7+7),lblMtd:'Tanggal 1\u2013'+h,tanpa:z.tanpa||[],cek:z.cek||[]};
}
/** Satu baris tabel (satu shift, satu hari, atau satu minggu): awal + masuk + BA - keluar = seharusnya, dibanding aktual. */
function diTabel(a,mode){
  var z=a[a.length-1], awal=mode?a[0].awal:a[0].awalAktual, m=diSum(a,'masuk'), b=diSum(a,'ba'), k=diSum(a,'keluar'), hit=awal+m+b-k, sel=z.aktual-hit;
  return {awal:awal,masuk:m,ba:b,keluar:k,hitung:hit,aktual:z.aktual,sel:sel,p:mode?(z.aktual?sel/z.aktual:0):diSum(a,'p'),ito:z.ito};
}

function pgDiscIto(){
  $('#page').innerHTML=pageH('Discrepancy & ITO','','')+'<div id="diBody"><div class="empty">Memuat\u2026</div></div>';
  var b=DI.bulan||fuToday().slice(0,7);
  diAmbil(b,!DI.bulan);
}
function diAmbil(bulan,mundur){
  return fetch('/api/reports/discrepancy?month='+bulan,{headers:{Authorization:'Bearer '+S.token}})
    .then(function(r){ return r.json().catch(function(){return {};}).then(function(j){ if(!r.ok) throw new Error(j.error||('HTTP '+r.status)); return j; }); })
    .then(function(d){
      if(S.page!=='fu-disc-ito') return;
      if(!d.rows.length&&mundur){ var x=new Date(Date.UTC(Number(bulan.slice(0,4)),Number(bulan.slice(5,7))-2,1)); return diAmbil(x.toISOString().slice(0,7),false); }   // awal bulan sebelum closing pertama: tampilkan bulan lalu
      var baru=DI.bulan!==bulan; DI.bulan=bulan; DI.data=d;
      if(d.rows.length){ var z=d.rows[d.rows.length-1], zh=Number(z.d.slice(8,10));
        if(!DI.hari||(DI.hari>zh||(DI.hari===zh&&DI.shift>z.s))){ DI.hari=zh; DI.shift=z.s; }
        if(baru) DI.minggu=diMinggu(DI.hari); }
      diRender();
    }).catch(function(e){ var b=$('#diBody'); if(b&&S.page==='fu-disc-ito') b.innerHTML='<div class="card"><div class="empty">Gagal memuat: '+esc(e.message)+'</div></div>'; });
}
function diRender(){
  var b=$('#diBody'); if(!b||!DI.data) return;
  var kosong=!DI.data.rows.length, disc=DI.tab==='disc';
  b.innerHTML='<div class="di-top"><div class="seg di-tab" role="group" aria-label="Pilih tampilan"><button type="button" data-di-tab="disc"'+(disc?' class="on"':'')+'>Discrepancy</button><button type="button" data-di-tab="ito"'+(disc?'':' class="on"')+'>ITO</button></div>'+
    '<div class="di-ctl">'+uiFld('Tanggal','<input type="date" id="diTgl" value="'+DI.bulan+'-'+String(DI.hari||1).padStart(2,'0')+'" max="'+fuToday()+'">')+
    (disc?'<div class="seg di-sh" role="group" aria-label="Shift"><button type="button" data-di-s="1"'+(DI.shift===1?' class="on"':'')+'>Shift 1</button><button type="button" data-di-s="2"'+(DI.shift===2?' class="on"':'')+'>Shift 2</button></div>'+
      '<button type="button" class="btn acc" id="diFoto"'+(kosong?' disabled':'')+'><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h3l2-3h6l2 3h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="4"/></svg>Ambil gambar</button>':'')+
    '</div></div>'+
    (kosong?'<div class="card"><div class="empty">Belum ada closing yang lengkap di '+esc(diBulan(DI.bulan))+'.</div></div>':disc?diLaporan():diIto());
  b.onclick=diKlik;
  $('#diTgl').onchange=function(){ var v=this.value; if(!v) return; DI.hari=Number(v.slice(8,10)); if(v.slice(0,7)!==DI.bulan){ diAmbil(v.slice(0,7),false); return; } diPas(); DI.minggu=diMinggu(DI.hari); diRender(); };
}
/** Tanggal / shift yang belum closing: pakai closing terakhir, dan bilang. */
function diPas(){
  var z=DI.data.rows[DI.data.rows.length-1]; if(!z) return; var zh=Number(z.d.slice(8,10));
  if(DI.hari>zh||(DI.hari===zh&&DI.shift>z.s)){ DI.hari=zh; DI.shift=z.s; toast('Closing baru sampai '+diTgl(zh)+' Shift '+z.s+'.'); }
}
function diKlik(e){
  var t=e.target.closest('button'); if(!t) return;
  if(t.dataset.diTab){ DI.tab=t.dataset.diTab; diRender(); }
  else if(t.dataset.diS){ DI.shift=Number(t.dataset.diS); diPas(); diRender(); }
  else if(t.dataset.diW){ DI.minggu=Number(t.dataset.diW)-1; DI.buka=0; diRender(); }
  else if(t.dataset.diM){ DI.mode=Number(t.dataset.diM); diRender(); }
  else if(t.dataset.diH){ var h=Number(t.dataset.diH); DI.buka=DI.buka===h?0:h; diRender(); var f=document.querySelector('[data-di-h="'+h+'"]'); if(f) f.focus(); }
  else if(t.id==='diFoto') diGambar();
}
function diPill(ok){ return '<span class="di-pill '+(ok?'ok':'bad')+'">'+(ok?'Meet target':'Out of target')+'</span>'; }
function diMuka(ok,z){ return '<svg class="di-muka '+(ok?'ok':'bad')+'" viewBox="0 0 48 48" width="'+z+'" height="'+z+'" aria-hidden="true"><circle cx="24" cy="24" r="22"/><path d="M16 19v3M32 19v3M'+(ok?'14 28q10 11 20 0':'15 35q9-9 18 0')+'"/></svg>'; }
function diR(l,v,cls){ return '<div class="di-r"><span>'+l+'</span><b'+(cls?' class="'+cls+'"':'')+'>'+v+'</b></div>'; }
function diCek(X){
  var o=[];
  if(X.cek.length) o.push('Cek sounding '+X.cek.map(function(c){return '<b>'+esc(c.kode)+'</b> (selisih '+diN(c.liter)+' L dalam satu shift)';}).join(', '));
  if(X.tanpa.length) o.push('Sounding belum diisi: <b>'+X.tanpa.map(esc).join(', ')+'</b>, stoknya diperkirakan dari buku');
  return o.length?'<div class="note di-note">'+o.join('. ')+'.</div>':'';
}
function diLaporan(){
  var X=diHitung(DI.data,DI.hari,DI.shift); if(!X) return '<div class="card"><div class="empty">Belum ada data.</div></div>';
  var kol=function(l,v,rows){ return '<div class="di-k"><small>'+l+'</small><div class="di-v">'+diN(v)+'</div>'+rows+'</div>'; }, op=function(x){ return '<i class="di-op" aria-hidden="true">'+x+'</i>'; };
  var kartu=function(l,sub,b,td){ return '<div class="di-c"><div class="di-h"><h4>'+l+'</h4>'+diPill(b.ok)+'</div><small>'+sub+'</small><div class="di-big '+(b.ok?'ok':'bad')+'"><span>'+diP(b.p)+'</span>'+diMuka(b.ok,42)+'</div>'+
    diR('Target','\u00b1 '+diP(b.t,td))+diR('Target liter','\u00b1 '+diN(b.tl)+' L')+diR('Qty selisih',diN(b.q)+' L')+'</div>'; };
  return diCek(X)+'<div class="card di-lap"><div class="di-jdl"><div><h3>DISCREPANCY &amp; STOCK FUEL</h3><p>SCM-FAW, Site Borneo Indobara</p></div><div class="di-ts"><div><small>Tanggal</small><b>'+diTgl(X.h)+'</b></div><div><small>Shift</small><b>'+X.s+'</b></div></div></div>'+
    '<div class="di-g3"><div class="di-c gelap"><div class="di-h"><h4>Fuel availability</h4>'+diPill(X.cover>DI_T.cover)+'</div><div class="di-big"><span class="xl">'+diN(X.cover,2)+' <small>hari</small></span>'+diMuka(X.cover>DI_T.cover,54)+'</div><small>Target di atas '+diN(DI_T.cover,1)+' hari</small></div>'+
    '<div class="di-c"><div class="di-h"><h4>Stock opname (aktual)</h4></div><div class="di-big"><span>'+diN(X.aktual)+'</span></div>'+diR('Gain/loss',diN(X.gain)+' L',X.gain<0?'bad':'ok')+diR('YTD discrepancy',diP(X.ytd,2),X.ytd<0?'bad':'ok')+'</div>'+
    '<div class="di-c"><div class="di-h"><h4>ITO</h4>'+diPill(X.ito>DI_T.ito)+'</div><div class="di-big"><span>'+diN(X.ito,2)+' <small>hari</small></span></div>'+diR('Target ITO','di atas '+diN(DI_T.ito,1)+' hari')+diR('Rata-rata pakai per hari',diN(X.pakai)+' L')+'</div></div>'+
    '<div class="di-c di-alur">'+kol('Stok awal ADM',X.awal.adm,X.awal.aktual===null?'':diR('Aktual',diN(X.awal.aktual)))+op('+')+kol('MTD GR (masuk)',X.gr.m,diR('Daily GR',diN(X.gr.d))+diR('Weekly GR',diN(X.gr.w)))+op('+')+
      kol('Koreksi BA',X.ba.m,diR('Daily BA',diN(X.ba.d)))+op('\u2212')+kol('MTD GI (keluar)',X.gi.m,diR('Daily GI',diN(X.gi.d))+diR('Weekly GI',diN(X.gi.w)))+op('=')+kol('Stok akhir ADM',X.adm,diR('Aktual',diN(X.aktual)))+'</div>'+
    '<div class="di-g3">'+kartu('Daily discrepancy',X.lblDaily,X.daily,4)+kartu('Weekly discrepancy',X.lblWeekly,X.weekly,4)+kartu('MTD discrepancy',X.lblMtd,X.mtd,2)+'</div>'+
    '<div class="di-ttd"><div>Diketahui oleh,</div><div>Diperiksa oleh,</div><div>Dibuat oleh,</div></div></div>';
}
function diIto(){
  var R=diBaris(DI.data.rows), z=R[R.length-1], bawa=DI.data.awal.aktual===null?null:DI.data.awal.aktual-DI.data.awal.adm, sel=z.aktual-z.akhir;
  var nW=diMinggu(z.h), w=Math.min(DI.minggu,nW), wk=R.filter(function(r){return diMinggu(r.h)===w;}), lim=DI_T.mtd;
  var maks=Math.max.apply(null,R.map(function(r){return Math.abs(r.p);}).concat([lim*1.25])), W=1000, H=190, y0=H/2, sk=(y0-6)/maks, bw=(W-46)/R.length;
  var g=R.map(function(r,i){ var t=Math.max(1,Math.abs(r.p)*sk), x=46+i*bw; return '<rect x="'+(x+1).toFixed(1)+'" y="'+(r.p>=0?y0-t:y0).toFixed(1)+'" width="'+Math.max(2,bw-2).toFixed(1)+'" height="'+t.toFixed(1)+'" rx="2" class="'+(Math.abs(r.p)>lim?'lwt':'')+'"><title>Tanggal '+r.h+' Shift '+r.s+': '+diP(r.p)+' ('+diN(r.dev||0)+' L)</title></rect>'+
    (r.s===1?'<text x="'+(x+bw).toFixed(1)+'" y="'+(H+14)+'" text-anchor="middle">'+r.h+'</text>':''); }).join('');
  var grs=function(v,l,p){ var y=(y0-v*sk).toFixed(1); return '<line x1="46" x2="'+W+'" y1="'+y+'" y2="'+y+'"'+(p?' stroke-dasharray="4 4"':'')+'/><text x="40" y="'+(Number(y)+4)+'" text-anchor="end">'+l+'</text>'; };
  var sel2=function(x){ return '<b class="'+(x.sel<0?'bad':'ok')+'">'+(x.sel>0?'+':'')+diN(x.sel)+'</b><small>'+(x.p>0?'+':'')+diP(x.p,DI.mode?2:4)+'</small>'; };
  var sel1=function(x,t){ return '<td class="r num">'+diN(x.awal)+'</td><td class="r num">'+diN(x.masuk)+'</td><td class="r num">'+(Math.round(x.ba)?diN(x.ba):'-')+'</td><td class="r num">'+diN(x.keluar)+'</td><td class="r num di-hit">'+diN(x.hitung)+'</td><td class="r num di-hit">'+diN(x.aktual)+'</td><td class="r num di-sel">'+(t?'<b>'+(x.sel>0?'+':'')+diN(x.sel)+'</b><small>'+(x.p>0?'+':'')+diP(x.p,DI.mode?2:4)+'</small>':sel2(x))+'</td><td class="r num">'+diN(x.ito,2)+'</td>'; };
  var hari=[]; wk.forEach(function(r){ if(hari.indexOf(r.h)<0) hari.push(r.h); });
  var tr=hari.map(function(h){ var a=wk.filter(function(r){return r.h===h;}), on=DI.buka===h;
    return '<tr><td><button type="button" class="di-hr" data-di-h="'+h+'" aria-expanded="'+on+'"><svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="'+(on?'M1 3l4 4 4-4':'M3 1l4 4-4 4')+'"/></svg>'+h+' '+DI_BLN[Number(DI.bulan.slice(5,7))-1].slice(0,3)+'</button></td>'+sel1(diTabel(a,DI.mode))+'</tr>'+
      (on?a.map(function(r){ return '<tr class="di-anak"><td>Shift '+r.s+(r.cek.length||r.tanpa.length?' <small class="bad">cek '+esc(r.cek.map(function(c){return c.kode;}).concat(r.tanpa).join(', '))+'</small>':'')+'</td>'+sel1(diTabel([r],DI.mode))+'</tr>'; }).join(''):''); }).join('');
  return '<div class="kpis k4">'+kpiU('ITO',diN(z.ito,2),'hari','Target di atas '+diN(DI_T.ito,1)+' hari',z.ito>DI_T.ito?'ok':'bad')+kpiU('Stok akhir administrasi',diN(z.akhir),'L','awal + masuk + BA \u2212 keluar')+
    kpiU('Stock aktual',diN(z.aktual),'L','closing '+diTgl(z.h)+' Shift '+z.s)+kpiU('Akumulasi selisih',diN(sel),'L',bawa===null?'aktual \u2212 administrasi':'termasuk bawaan bulan lalu '+diN(bawa)+' L',sel<0?'bad':'ok')+'</div>'+
    '<div class="card"><h3><span>Deviasi per shift (%)</span><span class="di-lg"><i></i>Dalam batas<i class="lwt"></i>Lewat \u00b1'+diP(lim,2)+'</span></h3><div class="di-gr"><svg viewBox="0 0 '+W+' '+(H+20)+'" role="img" aria-label="Deviasi tiap shift '+esc(diBulan(DI.bulan))+'">'+grs(lim,diN(lim*100,2),1)+grs(-lim,'\u2212'+diN(lim*100,2),1)+g+grs(0,'0')+'</svg></div></div>'+
    '<div class="card"><h3><span>Hitungan stok per hari (liter)</span><span class="tools di-w">'+[0,1,2,3,4].slice(0,nW+1).map(function(k){ return '<button type="button" class="btn sm'+(k===w?'':' ghost')+'" data-di-w="'+(k+1)+'" aria-pressed="'+(k===w)+'">Minggu '+(k+1)+'</button>'; }).join('')+'</span></h3>'+
    '<div class="di-md"><div class="seg" role="group" aria-label="Pilih selisih"><button type="button" data-di-m="0"'+(DI.mode?'':' class="on"')+'>Selisih hari itu</button><button type="button" data-di-m="1"'+(DI.mode?' class="on"':'')+'>Akumulasi dari administrasi</button></div><span>Klik tanggal untuk lihat Shift 1 dan 2</span></div>'+
    '<div class="tbl-wrap"><table class="di-t no-filter"><thead><tr><th>Tanggal</th><th>Stok awal<small>'+(DI.mode?'administrasi':'aktual sebelumnya')+'</small></th><th>+ Masuk</th><th>+ BA</th><th>\u2212 Keluar</th><th>= Seharusnya</th><th>Aktual tangki</th><th>Selisih</th><th>ITO<small>hari</small></th></tr></thead><tbody>'+tr+
    '</tbody><tfoot><tr><td>Total minggu '+(w+1)+'</td>'+sel1(diTabel(wk,DI.mode),1)+'</tr></tfoot></table></div></div>';
}

/* ---------- Ambil gambar: laporan yang sama + kop dan footer PPA, digambar di canvas ---------- */
function diImg(src){ return new Promise(function(ok,no){ var i=new Image(); i.onload=function(){ok(i);}; i.onerror=function(){no(new Error('Kop laporan tidak bisa dimuat'));}; i.src=src; }); }
function diNama(X){ return 'Discrepancy '+X.h+' '+diBulan(DI.bulan)+' Shift '+X.s+'.png'; }
function diCanvas(X,kop,kaki){
  var W=1120, P=32, hk=Math.round(W*kop.height/kop.width), hf=Math.round(W*kaki.height/kaki.width), H=hk+930+hf, cv=document.createElement('canvas'), c=cv.getContext('2d');
  cv.width=W*2; cv.height=H*2; c.scale(2,2); c.fillStyle='#fff'; c.fillRect(0,0,W,H); c.drawImage(kop,0,0,W,hk);
  var F='"Fira Sans",Arial,sans-serif', M='"JetBrains Mono",Menlo,Consolas,monospace', INK='#26262B', MU='#63626A', OK='#17734A', BAD='#C0332A';
  var t=function(s,x,y,f,col,al){ c.font=f; c.fillStyle=col||INK; c.textAlign=al||'left'; c.textBaseline='alphabetic'; c.fillText(s,x,y); return c.measureText(s).width; };
  var kotak=function(x,y,w,h,bg,bd){ c.beginPath(); c.moveTo(x+18,y); c.arcTo(x+w,y,x+w,y+h,18); c.arcTo(x+w,y+h,x,y+h,18); c.arcTo(x,y+h,x,y,18); c.arcTo(x,y,x+w,y,18); c.closePath(); c.fillStyle=bg||'#fff'; c.fill(); c.lineWidth=1; c.strokeStyle=bd||'#E1DDD7'; c.stroke(); };
  var pill=function(ok,xr,y){ var s=ok?'Meet target':'Out of target'; c.font='600 12px '+F; var w=c.measureText(s).width+22; c.beginPath(); c.arc(xr-w+11,y+11,11,Math.PI/2,Math.PI*1.5); c.arc(xr-11,y+11,11,-Math.PI/2,Math.PI/2); c.closePath(); c.fillStyle=ok?'#E2F3E9':'#FBE7E4'; c.fill(); t(s,xr-11,y+15,'600 12px '+F,ok?OK:BAD,'right'); };
  var muka=function(ok,x,y,r){ c.beginPath(); c.arc(x,y,r,0,7); c.fillStyle=ok?'#6CC495':'#F2B04E'; c.fill(); c.strokeStyle=INK; c.lineWidth=r/8; c.lineCap='round'; var u=r/22; c.beginPath(); c.moveTo(x-8*u,y-5*u); c.lineTo(x-8*u,y-2*u); c.moveTo(x+8*u,y-5*u); c.lineTo(x+8*u,y-2*u);
    if(ok){ c.moveTo(x-10*u,y+4*u); c.quadraticCurveTo(x,y+15*u,x+10*u,y+4*u); } else { c.moveTo(x-9*u,y+11*u); c.quadraticCurveTo(x,y+2*u,x+9*u,y+11*u); } c.stroke(); c.lineCap='butt'; };
  var baris=function(l,v,x,y,w,col){ c.strokeStyle='#E7E4DF'; c.lineWidth=1; c.beginPath(); c.moveTo(x,y); c.lineTo(x+w,y); c.stroke(); t(l,x,y+23,'400 13px '+F,MU); t(v,x+w,y+23,'600 13px '+F,col||INK,'right'); };
  var y=hk+42;
  t('DISCREPANCY & STOCK FUEL',P,y,'700 28px '+F); t('SCM-FAW, Site Borneo Indobara',P,y+23,'400 14px '+F,MU);
  t('Shift',W-P,y-12,'500 13px '+F,MU,'right'); t(String(X.s),W-P,y+11,'600 18px '+F,INK,'right'); t('Tanggal',W-P-62,y-12,'500 13px '+F,MU,'right'); t(diTgl(X.h),W-P-62,y+11,'600 18px '+F,INK,'right');
  c.fillStyle=INK; c.fillRect(P,y+38,W-P*2,3); y+=58;
  var g=16, cw=(W-P*2-g*2)/3, x1=P, x2=P+cw+g, x3=P+(cw+g)*2, d=20, h1=190;
  kotak(x1,y,cw,h1,INK,INK); t('Fuel availability',x1+d,y+33,'500 13px '+F,'#C9C7CF'); pill(X.cover>DI_T.cover,x1+cw-d,y+18); var ww=t(diN(X.cover,2),x1+d,y+100,'600 50px '+M,'#fff'); t('hari',x1+d+ww+10,y+100,'400 16px '+F,'#C9C7CF'); muka(X.cover>DI_T.cover,x1+cw-d-27,y+84,27); t('Target di atas '+diN(DI_T.cover,1)+' hari',x1+d,y+140,'400 13px '+F,'#C9C7CF');
  kotak(x2,y,cw,h1); t('Stock opname (aktual)',x2+d,y+33,'500 13px '+F,MU); t(diN(X.aktual),x2+d,y+80,'600 32px '+M); baris('Gain/loss',diN(X.gain)+' L',x2+d,y+104,cw-d*2,X.gain<0?BAD:OK); baris('YTD discrepancy',diP(X.ytd,2),x2+d,y+142,cw-d*2,X.ytd<0?BAD:OK);
  kotak(x3,y,cw,h1); t('ITO',x3+d,y+33,'500 13px '+F,MU); pill(X.ito>DI_T.ito,x3+cw-d,y+18); ww=t(diN(X.ito,2),x3+d,y+80,'600 32px '+M); t('hari',x3+d+ww+8,y+80,'400 14px '+F,MU); baris('Target ITO','di atas '+diN(DI_T.ito,1)+' hari',x3+d,y+104,cw-d*2); baris('Rata-rata pakai per hari',diN(X.pakai)+' L',x3+d,y+142,cw-d*2);
  y+=h1+g; var h2=166; kotak(P,y,W-P*2,h2);
  var K=[['Stok awal ADM',X.awal.adm,X.awal.aktual===null?[]:[['Aktual',X.awal.aktual]],'+'],['MTD GR (masuk)',X.gr.m,[['Daily GR',X.gr.d],['Weekly GR',X.gr.w]],'+'],['Koreksi BA',X.ba.m,[['Daily BA',X.ba.d]],'\u2212'],['MTD GI (keluar)',X.gi.m,[['Daily GI',X.gi.d],['Weekly GI',X.gi.w]],'='],['Stok akhir ADM',X.adm,[['Aktual',X.aktual]],'']], og=38, kw=(W-P*2-d*2-og*4)/5;
  K.forEach(function(k,i){ var x=P+d+i*(kw+og); t(k[0],x,y+30,'500 13px '+F,MU); t(diN(k[1]),x,y+58,'600 21px '+M); k[2].forEach(function(r,j){ baris(r[0],diN(r[1]),x,y+74+j*37,kw); }); if(k[3]) t(k[3],x+kw+og/2,y+88,'600 22px '+F,MU,'center'); });
  y+=h2+g; var h3=252;
  [[x1,'Daily discrepancy',X.lblDaily,X.daily,4],[x2,'Weekly discrepancy',X.lblWeekly,X.weekly,4],[x3,'MTD discrepancy',X.lblMtd,X.mtd,2]].forEach(function(k){ var x=k[0], b=k[3]; kotak(x,y,cw,h3); t(k[1],x+d,y+33,'600 15px '+F); pill(b.ok,x+cw-d,y+18); t(k[2],x+d,y+54,'400 13px '+F,MU); t(diP(b.p),x+d,y+106,'600 34px '+M,b.ok?OK:BAD); muka(b.ok,x+cw-d-21,y+94,21);
    baris('Target','\u00b1 '+diP(b.t,k[4]),x+d,y+130,cw-d*2); baris('Target liter','\u00b1 '+diN(b.tl)+' L',x+d,y+168,cw-d*2); baris('Qty selisih',diN(b.q)+' L',x+d,y+206,cw-d*2); });
  y+=h3+34; ['Diketahui oleh,','Diperiksa oleh,','Dibuat oleh,'].forEach(function(s,i){ var x=[x1,x2,x3][i]; t(s,x+cw/2,y,'400 14px '+F,INK,'center'); c.strokeStyle=INK; c.lineWidth=1; c.beginPath(); c.moveTo(x+d,y+78); c.lineTo(x+cw-d,y+78); c.stroke(); });
  c.drawImage(kaki,0,H-hf,W,hf);
  return cv;
}
function diGambar(){
  var X=diHitung(DI.data,DI.hari,DI.shift); if(!X) return;
  loading(true,'Membuat gambar\u2026');
  var huruf=document.fonts&&document.fonts.load?Promise.all(['700 28px "Fira Sans"','600 13px "Fira Sans"','500 13px "Fira Sans"','400 13px "Fira Sans"','600 32px "JetBrains Mono"'].map(function(f){return document.fonts.load(f).catch(function(){});})):Promise.resolve();
  Promise.all([diImg(BA_LH.h),diImg(BA_LH.f),huruf]).then(function(a){
    return new Promise(function(ok,no){ diCanvas(X,a[0],a[1]).toBlob(function(b){ b?ok(b):no(new Error('Gambar laporan gagal dibuat')); },'image/png'); });
  }).then(function(blob){
    loading(false); if(S.page!=='fu-disc-ito') return;
    if(DI.url) URL.revokeObjectURL(DI.url); DI.url=URL.createObjectURL(blob);
    var nama=diNama(X), file=typeof File==='function'?new File([blob],nama,{type:'image/png'}):null, bisa=!!(file&&navigator.canShare&&navigator.canShare({files:[file]}));
    modal('Gambar laporan','<img class="di-img" alt="'+esc(nama)+'" src="'+DI.url+'">'+(bisa?'':'<p class="note">Browser ini tidak bisa membagikan gambar langsung. Simpan dulu, lalu kirim dari WA.</p>'),
      '<button type="button" class="btn ghost" id="diTutup">Tutup</button><button type="button" class="btn'+(bisa?' ghost':'')+'" id="diSimpan">Simpan gambar</button>'+(bisa?'<button type="button" class="btn" id="diBagi">Bagikan ke WA</button>':''));
    $('#diTutup').onclick=closeModal;
    $('#diSimpan').onclick=function(){ var l=document.createElement('a'); l.href=DI.url; l.download=nama; document.body.appendChild(l); l.click(); l.remove(); };
    if(bisa) $('#diBagi').onclick=function(){ navigator.share({files:[file],title:nama}).catch(function(){}); };
  }).catch(fail);
}
