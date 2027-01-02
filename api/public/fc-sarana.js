/* Input Sarana: jatah liter dari KM, simpan Actual Pengisian, lalu dicek dan dikirim dari Belum Terkirim tab Pengisian Sarana.
   Semua hitungan dari server (/api/sarana, rumus di api/src/sarana_core.js). Kirim, portal, edit, hapus memakai jalur Belum Terkirim yang sama.
   Nama global ISR/isrAmbil/isrGambar sengaja beda dari SR/srAmbil/srGambar milik Monthly Stock/Rencana (fc-stockrencana.js + ba-ui.js):
   nama yang sama membuat unit/KM undefined dan panel kanan kosong (bug 02/01/2027). Jangan diganti balik. */
var ISR={init:null,unit:'',km:'',tgl:'',shift:1,ft:'FS10',h:null,seq:0,t:0,pilih:{}};
function srN(v,d){ return v==null?'-':Number(v).toLocaleString('id-ID',{minimumFractionDigits:d||0,maximumFractionDigits:d||0}); }
function srTgl(k){ return k?k.slice(8)+'/'+k.slice(5,7)+'/'+k.slice(0,4):'-'; }
function srWaktu(iso){ return new Date(new Date(iso).getTime()+8*3600e3).toISOString().slice(0,16).replace('T',' '); }
/** Yang diketik jadi kode unit: kode lengkap, atau nomor lambung saja bila hanya cocok satu unit. */
function srCariUnit(teks,daftar){
  var q=String(teks||'').trim().toUpperCase().replace(/\s+/g,' '); if(!q) return '';
  var pas=daftar.filter(function(u){ return u.kode===q; }); if(pas.length) return q;
  var rapat=function(s){ return s.replace(/[^A-Z0-9]/g,''); }, r=rapat(q);
  pas=daftar.filter(function(u){ return rapat(u.kode)===r; }); if(pas.length===1) return pas[0].kode;
  pas=/^\d{3,}$/.test(q)?daftar.filter(function(u){ return u.kode.slice(-q.length-1)==='-'+q; }):[];
  return pas.length===1?pas[0].kode:'';
}
/** Unit yang kodenya memuat ketikan, untuk dipilih bila nomornya dipakai lebih dari satu unit. */
function srMirip(teks,daftar){ var q=String(teks).toUpperCase().replace(/[^A-Z0-9]/g,''); return q.length<2?[]:daftar.filter(function(u){ return u.kode.replace(/[^A-Z0-9]/g,'').indexOf(q)>=0; }).slice(0,12); }
function srBedaTxt(act,rek){
  if(!(act>0)) return ['Isi liternya dulu','warn'];
  if(rek==null) return ['Unit ini belum punya patokan KM, isi sesuai pengisian','warn'];
  var d=Math.round((act-rek)*100)/100;
  return d===0?['Sama dengan rekomendasi','ok']:d<0?['Kurang '+srN(-d,-d%1?1:0)+' L dari rekomendasi','warn']:['Lebih '+srN(d,d%1?1:0)+' L dari rekomendasi','bad'];
}

/** Label kolom, dengan keterangan kecil di kanannya. */
function srLbl(t,id,ket){ return '<div class="sr-lb"><label'+(id?' for="'+id+'"':'')+'>'+t+'</label>'+(ket?'<small>'+ket+'</small>':'')+'</div>'; }
function srRekBox(rek,ket){ $('#srRek').innerHTML='<div><b>Rekomendasi isi</b>'+(ket?'<small>'+ket+'</small>':'')+'</div><strong>'+(rek==null?'-':srN(rek))+' <small>L</small></strong>'; }

function pgSarana(){
  $('#page').innerHTML='<div class="sr-judul"><h2>Input Sarana</h2><p>Pengisian sarana dari storage, rekomendasi liter dari KM.</p></div><div class="sr-top" id="srTools"></div>'+
    '<div class="sr-g"><div class="card sr-f"><div class="sr-2"><div class="field">'+srLbl('Tanggal','srTgl')+'<input type="date" id="srTgl"></div>'+
    '<div class="field">'+srLbl('Shift')+'<div class="seg" id="srShift" role="group" aria-label="Shift"><button type="button" data-v="1">Shift 1</button><button type="button" data-v="2">Shift 2</button></div></div></div>'+
    '<div class="field">'+srLbl('Diisi dari','srFt')+'<select id="srFt"></select></div>'+
    '<div class="field">'+srLbl('Unit sarana','srUnit')+'<input id="srUnit" class="sr-un" list="srDl" autocomplete="off"><datalist id="srDl"></datalist></div>'+
    '<div class="field">'+srLbl('KM sekarang','srKm')+'<input id="srKm" class="sr-km" inputmode="numeric" autocomplete="off"></div>'+
    '<div id="srSalah" role="alert"></div><div class="sr-ri" id="srRek" aria-live="polite"></div><button type="button" class="btn sr-ok" id="srSimpan" disabled>Simpan</button></div>'+
    '<div class="card sr-h" id="srHasil"></div></div>'+
    '<div class="card tc" id="srRekap"></div>';
  $('#srUnit').value=ISR.unit||''; $('#srKm').value=ISR.km||''; isrGambar();
  run('apiSaranaInit',S.token).then(function(R){
    if(S.page!=='fu-sarana') return; ISR.init=R;
    if(!ISR.tgl||ISR.hari!==R.tanggal+R.shift){ ISR.tgl=R.tanggal; ISR.shift=R.shift; ISR.hari=R.tanggal+R.shift; }
    if(R.ft.indexOf(ISR.ft)<0) ISR.ft=R.ft[0]||'';
    $('#srTgl').value=ISR.tgl; $('#srFt').innerHTML=opt(R.ft,ISR.ft); srShift(); srDaftar();
  }).catch(function(e){ fail(e); if($('#srHasil')) $('#srHasil').innerHTML='<div class="empty">'+esc(e.message)+'</div>'; });
  $('#srTgl').onchange=function(){ ISR.tgl=this.value; };
  $('#srFt').onchange=function(){ ISR.ft=this.value; };
  $('#srShift').onclick=function(e){ var b=e.target.closest('button'); if(b){ ISR.shift=Number(b.dataset.v); srShift(); } };
  $('#srUnit').oninput=function(){ var u=srCariUnit(this.value,ISR.init?ISR.init.unit:[]); if(u===ISR.unit){ if(!u) isrGambar(); return; } ISR.unit=u; ISR.km=''; $('#srKm').value=''; ISR.h=null; isrAmbil(0); };
  $('#srUnit').onblur=function(){ if(ISR.unit) this.value=ISR.unit; };
  $('#srKm').oninput=function(){ this.value=ISR.km=this.value.replace(/\D/g,'').slice(0,7); isrAmbil(250); };
  $('#srKm').onkeydown=function(e){ if(e.key==='Enter'&&!$('#srSimpan').disabled) srActual(); };
  $('#srSimpan').onclick=srActual;
}
/** Daftar unit baru datang: isi pilihan, dan baca lagi yang mungkin sudah diketik sebelum daftarnya sampai. */
function srDaftar(){
  if(!$('#srDl')) return; var u=$('#srUnit');
  $('#srDl').innerHTML=ISR.init.unit.map(function(x){ return '<option value="'+esc(x.kode)+'">'; }).join('');
  if(u.value) ISR.unit=srCariUnit(u.value,ISR.init.unit); else u.value=ISR.unit||'';
  srTools(); isrGambar(); isrAmbil(0);
}
function srShift(){ $('#srShift').querySelectorAll('button').forEach(function(b){ var on=Number(b.dataset.v)===ISR.shift; b.classList.toggle('on',on); b.setAttribute('aria-pressed',on); }); }
function srTools(){
  var R=ISR.init, el=$('#srTools'); if(!el||!R) return;
  el.innerHTML=(R.tarik?'<span class="mu">Data sheet sampai '+srTgl(R.tarik.sampai)+'</span> ':'')+(R.admin?'<button type="button" class="btn ghost sm" id="srTarik">Tarik data dari Sheet</button>':'');
  if($('#srTarik')) $('#srTarik').onclick=srTarikForm;
}
function isrAmbil(ms){
  clearTimeout(ISR.t); var seq=++ISR.seq; if($('#srSimpan')) $('#srSimpan').disabled=true;
  if(!ISR.unit){ ISR.h=null; isrGambar(); return; }
  ISR.t=setTimeout(function(){
    run('apiSaranaUnit',S.token,ISR.unit,ISR.km).then(function(h){ if(seq!==ISR.seq||S.page!=='fu-sarana') return; ISR.h=h; isrGambar(); }).catch(function(e){ if(seq===ISR.seq) fail(e); });
  },ms);
}
function isrGambar(){
  var h=ISR.h, R=ISR.init, box=$('#srHasil'); if(!box) return;
  var kosong=R&&!R.unit.length; if(!h) srRekBox(null,'');
  $('#srRekap').classList.toggle('hidden',!h);
  if(!h){ var q=$('#srUnit').value.trim(), mirip=q&&R&&!ISR.unit?srMirip(q,R.unit):[];
    if(q&&R&&!kosong&&!ISR.unit){ box.innerHTML='<div class="empty">'+(mirip.length?'Pilih unitnya':'Unit '+esc(q.toUpperCase())+' tidak ada di daftar')+'</div>'+(mirip.length?'<div class="sr-pl">'+mirip.map(function(u){ return '<button type="button" class="btn ghost sm" data-sr-u="'+esc(u.kode)+'">'+esc(u.kode)+'</button>'; }).join('')+'</div>':'');
      box.querySelectorAll('[data-sr-u]').forEach(function(b){ b.onclick=function(){ $('#srUnit').value=ISR.unit=b.dataset.srU; isrAmbil(0); $('#srKm').focus(); }; }); $('#srSalah').innerHTML=''; $('#srSimpan').disabled=true; return; }
    box.innerHTML='<div class="empty">'+(ISR.unit?'Memuat…':kosong?(R.admin?'Data sarana belum ada. Klik Tarik data dari Sheet dulu.':'Data sarana belum ada. Minta admin menarik data dari Sheet dulu.'):'Pilih unit dulu')+'</div>'; $('#srRekap').innerHTML=''; $('#srSalah').innerHTML=''; $('#srSimpan').disabled=true; return; }
  var baru=h.kmTerakhir==null, isi=ISR.km!=='', tolak=h.masalah==='kecil'||h.masalah==='sama', bisa=isi&&!tolak;
  $('#srKm').placeholder=baru?'':'Terakhir '+srN(h.kmTerakhir);
  $('#srSalah').innerHTML=h.masalah==='kecil'?'<div class="sr-e bad">KM lebih kecil dari yang terakhir, '+srN(h.kmTerakhir)+'. Cek lagi KM-nya.</div>':h.masalah==='sama'?'<div class="sr-e bad">KM ini sudah pernah diinput. Cek lagi, takutnya dobel.</div>':
    h.masalah==='jauh'?'<div class="sr-e warn">Jaraknya '+srN(h.jarak)+' km dari yang terakhir. Pastikan KM-nya benar.</div>':'';
  var asal=!isi?'Isi KM sekarang dulu':tolak?'KM belum bisa dihitung':baru?'Belum ada patokan KM':h.dariSap!=null&&h.dariDb!=null?'Dari SAP '+srN(h.dariSap)+' L, dari input harian '+srN(h.dariDb)+' L. Dipakai yang kecil.':h.dariSap!=null?'Dihitung dari KM di SAP':'Dihitung dari input harian';
  var r=function(l,v){ return '<div class="sr-r"><span>'+l+'</span><b>'+v+'</b></div>'; };
  box.innerHTML='<div class="sr-t"><h3>'+esc(h.unit)+'</h3>'+(h.status?chip(h.status,h.status==='BOROS'?'bad':'ok'):'')+'</div>'+
    '<div>'+r('KM sebelumnya',srN(h.kmTerakhir))+r('Jarak tempuh',h.jarak==null?'-':srN(h.jarak)+' km')+r('KM/liter',srN(h.kml,1))+r('Standar '+esc(h.kat),srN(h.std,1))+r('Pengisian terakhir',h.isiTerakhir==null?'-':srN(h.isiTerakhir)+' liter')+'</div>'+
    (R&&R.admin?'<button type="button" class="btn ghost sm sr-rs" id="srReset">Reset KM</button>':'');
  srRekBox(h.rekomendasi,asal);
  if($('#srReset')) $('#srReset').onclick=srResetForm;
  $('#srSimpan').disabled=!bisa;
  var st={SHEET:['Data sheet','mute'],MENUNGGU:['Belum terkirim','warn'],TERKIRIM:['Terkirim','ok'],DITOLAK:['Ditolak SS6','bad']};
  $('#srRekap').innerHTML='<h3><span>Rekap pengisian '+esc(h.unit)+'</span></h3><div class="tbl-wrap"><table class="dense"><thead><tr><th>Tanggal</th><th>Shift</th><th>Dari</th><th class="r">KM</th><th class="r">Rekomendasi (L)</th><th class="r">Actual (L)</th><th>Reference</th><th>SS6</th></tr></thead><tbody>'+
    (h.rekap.map(function(x){ var s=st[x.status]||[x.status,'mute']; return '<tr><td>'+srTgl(x.tanggal)+'</td><td>'+esc(x.shift)+'</td><td>'+esc(x.ft||'-')+'</td><td class="r num">'+srN(x.km)+'</td><td class="r num">'+srN(x.rek)+'</td><td class="r num"'+(x.alasan?' title="'+esc(x.alasan)+'"':'')+'><b>'+srN(x.act,x.act%1?1:0)+'</b></td><td class="mono">'+esc(x.ref)+'</td><td>'+chip(s[0],s[1])+'</td></tr>'; }).join('')||
    '<tr><td colspan="8" class="empty">Belum ada pengisian</td></tr>')+'</tbody></table></div>';
}

/** Muncul sebelum simpan: actual awalnya sama dengan rekomendasi, boleh diganti. */
function srActual(){
  var h=ISR.h, rek=h.rekomendasi, d={unit:h.unit,km:Number(ISR.km),tanggal:ISR.tgl,shift:ISR.shift,ft:ISR.ft};
  if(!d.tanggal){ toast('Tanggal wajib diisi'); return; }
  modal('Actual Pengisian','<div class="tf sr-m"><p class="mu">'+esc(d.unit)+', dari '+esc(d.ft)+'</p>'+
    (rek==null?'':'<div class="sr-r sr-rk"><span>Rekomendasi</span><b>'+srN(rek)+' liter</b></div>')+
    '<div class="field"><label for="srAct">Actual pengisian (liter)</label><input id="srAct" class="sr-act" inputmode="decimal" autocomplete="off" value="'+(rek||'')+'"></div>'+
    '<div id="srBeda" class="sr-e"></div><div class="field hidden" id="srAlB"><label for="srAl">Alasan isi lebih</label><input id="srAl" placeholder="Contoh: jalan ke luar site"></div>'+
    '<div class="sr-r"><span>Reference</span><b>S.'+d.shift+'.KM-'+d.km+'</b></div></div>',
    '<button class="btn ghost" data-close>Batal</button><span class="sp"></span><button class="btn" id="srSave">Simpan</button>');
  $('#modalRoot .modal').classList.add('m-sm');
  var a=$('#srAct'), al=$('#srAl'), nilai=function(){ return Number(a.value.replace(',','.')); };
  var cek=function(){ var v=nilai(), t=srBedaTxt(v,rek), lebih=rek!=null&&v>rek;
    $('#srBeda').className='sr-e '+t[1]; $('#srBeda').textContent=t[0]; $('#srAlB').classList.toggle('hidden',!lebih); $('#srSave').disabled=!(v>0)||(lebih&&!al.value.trim()); };
  a.oninput=function(){ a.value=a.value.replace(/[^\d.,]/g,''); cek(); }; al.oninput=cek; cek(); a.focus(); a.select();
  var simpan=function(){
    var b=$('#srSave'); if(b.disabled) return; b.disabled=true; d.actual=nilai(); d.alasan=al.value.trim();
    run('apiSaranaSimpan',S.token,d).then(function(o){ closeModal(); ISR.km=''; if($('#srKm')) $('#srKm').value=''; toast(o.unit+' '+srN(o.actual,o.actual%1?1:0)+' liter tersimpan, masuk ke Belum Terkirim',4500); isrAmbil(0); })
      .catch(function(e){ b.disabled=false; fail(e); }); };
  $('#srSave').onclick=simpan; [a,al].forEach(function(x){ x.onkeydown=function(e){ if(e.key==='Enter') simpan(); }; });
}
function srResetForm(){
  var u=ISR.h.unit;
  modal('Reset KM '+u,'<div class="tf"><p>Dipakai kalau speedometer unit diganti atau di-reset. Perhitungan '+esc(u)+' mulai lagi dari KM baru, rekap lama tidak dihapus.</p>'+fldH('srRk','KM baru','',{num:1})+fldH('srRa','Alasan','',{ph:'Contoh: ganti speedometer'})+'</div>',
    '<button class="btn ghost" data-close>Batal</button><span class="sp"></span><button class="btn" id="srRo">Reset KM</button>');
  $('#srRo').onclick=function(){ var b=this; b.disabled=true;
    run('apiSaranaReset',S.token,{unit:u,km:$('#srRk').value.replace(/\D/g,''),alasan:$('#srRa').value.trim()}).then(function(){ closeModal(); toast('KM '+u+' sudah di-reset'); isrAmbil(0); }).catch(function(e){ b.disabled=false; fail(e); }); };
}
function srTarikForm(){
  var R=ISR.init, t=R.tarik;
  modal('Tarik data dari Sheet','<div class="tf"><p>Semua data LIST, DATABASE dan MB51 dari sheet MONITORING SARANA diambil ulang. Input yang dibuat di web tidak berubah.</p>'+
    (t?'<p class="mu">Terakhir ditarik '+srWaktu(t.waktu)+' oleh '+esc(t.oleh)+': '+srN(t.db)+' input harian, '+srN(t.sap)+' baris SAP, '+srN(t.unit)+' unit.</p>':'')+
    fldH('srLk','Link Google Sheet'+(R.adaSheet?' (kosongkan kalau masih sama)':''),'',{ph:'https://docs.google.com/spreadsheets/d/...'})+'<div id="srTk"></div></div>',
    '<button class="btn ghost" data-close>Tutup</button><span class="sp"></span><button class="btn" id="srTo">Tarik data</button>');
  var b=$('#srTo'), info=function(m,c){ if($('#srTk')) $('#srTk').innerHTML='<div class="sr-e '+c+'">'+esc(m)+'</div>'; };
  var pantau=function(){ run('apiSaranaTarikStatus',S.token).then(function(j){
      if(j.mulai){ info(j.tahap+'… bisa sampai beberapa menit. Boleh ditutup, prosesnya tetap jalan.','warn'); if($('#srTk')) setTimeout(pantau,3000); return; }
      if($('#srTo')) $('#srTo').disabled=false;
      if(j.gagal) return info(j.gagal,'bad');
      if(j.selesai){ info('Selesai: '+srN(j.selesai.db)+' input harian, '+srN(j.selesai.sap)+' baris SAP, '+srN(j.selesai.unit)+' unit.','ok'); if(S.page==='fu-sarana') run('apiSaranaInit',S.token).then(function(x){ ISR.init=x; srDaftar(); }); }
    }).catch(function(e){ info(e.message,'bad'); if($('#srTo')) $('#srTo').disabled=false; }); };
  b.onclick=function(){ b.disabled=true; run('apiSaranaTarik',S.token,$('#srLk').value.trim()).then(pantau).catch(function(e){ b.disabled=false; info(e.message,'bad'); }); };
}

/* ---------- Belum Terkirim: tab Pengisian FT / Pengisian Sarana ---------- */
function srTabHtml(aktif){
  return '<div class="seg sr-tab" id="srTab"><button type="button" data-v="ft"'+(aktif==='ft'?' class="on"':'')+'>Pengisian FT <span id="srNf"></span></button><button type="button" data-v="sarana"'+(aktif==='sarana'?' class="on"':'')+'>Pengisian Sarana <span id="srNs"></span></button></div>'; }
function srTabBind(aktif){
  $('#srTab').onclick=function(e){ var b=e.target.closest('button'); if(b&&b.dataset.v!==aktif){ F.btTab=b.dataset.v; pgBelumTerkirim(); } };
  if(aktif==='ft') run('apiSaranaBelum',S.token).then(function(R){ if($('#srNs')) $('#srNs').textContent='('+R.rows.length+')'; }).catch(function(){});
  else run('apiBelumTerkirimList',S.token).then(function(R){ if($('#srNf')) $('#srNf').textContent='('+R.total+')'; }).catch(function(){});
}
function pgBelumSarana(){
  $('#page').innerHTML=pageH('Belum Terkirim','','')+srTabHtml('sarana')+'<div class="kpis k3" id="srKpi"></div><div class="card tc"><h3><span>Cek dulu, centang yang sudah sesuai</span></h3><div class="sr-bk" id="srBulk"></div><div class="tbl-wrap" id="srTbl"><div class="empty">Memuat…</div></div></div>';
  srTabBind('sarana');
  run('apiSaranaBelum',S.token).then(function(R){
    if(!$('#srTbl')) return;
    var rows=R.rows, ada={}; rows.forEach(function(x){ if(ISR.pilih[x.client_id]) ada[x.client_id]=1; }); ISR.pilih=ada;
    var sel=function(){ return rows.filter(function(x){ return ISR.pilih[x.client_id]; }); }, jum=function(a){ return a.reduce(function(t,x){ return t+(Number(x.volume)||0); },0); };
    $('#srNs').textContent='('+rows.length+')';
    var draw=function(){
      var p=sel(), semua=rows.length&&p.length===rows.length, mati=p.length?'':' disabled';
      $('#srKpi').innerHTML=kpiU('Belum terkirim',n0(rows.length),'data','')+kpiU('Total actual',n0(jum(rows)),'L','')+kpiU('Sudah dicek',n0(p.length),'dari '+rows.length,'');
      $('#srBulk').innerHTML='<span><b>'+n0(p.length)+'</b> data dipilih · <b>'+n0(jum(p))+' L</b></span><span class="sp"></span><button class="btn ghost sm" id="srHps"'+mati+'>Hapus Terpilih</button><button class="btn ghost sm" id="srPrt"'+mati+' title="Kirim lewat portal ppa-bib.net">Input Portal Terpilih</button><button class="btn sm" id="srKrm"'+mati+'>Kirim ke SS6</button>';
      $('#srKrm').onclick=function(){ btSinkron(sel()); }; $('#srPrt').onclick=function(){ btPortal(sel()); }; $('#srHps').onclick=function(){ btHapusBanyak(sel()); };
      $('#srTbl').innerHTML='<table class="dense"><thead><tr><th><input type="checkbox" id="srAll" aria-label="Pilih semua"'+(semua?' checked':'')+'></th><th>Tanggal</th><th>Shift</th><th>Dari</th><th>Unit</th><th>Unit di SS6</th><th class="r">Rekomendasi (L)</th><th class="r">Actual (L)</th><th>Reference</th><th>Diinput</th><th></th></tr></thead><tbody>'+
        (rows.map(function(x,i){ return '<tr'+(ISR.pilih[x.client_id]?' class="sr-on"':'')+'><td><input type="checkbox" data-sr-p="'+i+'" aria-label="'+esc(x.unit)+' sudah sesuai"'+(ISR.pilih[x.client_id]?' checked':'')+'></td><td>'+srTgl(x.tanggal)+'</td><td>'+esc(x.shift)+'</td><td>'+esc(x.ft)+'</td><td><b>'+esc(x.unit)+'</b></td><td>'+esc(x.cn)+'</td>'+
          '<td class="r num">'+srN(x.rek)+'</td><td class="r num"><b>'+srN(x.volume,x.volume%1?1:0)+'</b>'+(x.alasan?'<br><small class="mu">'+esc(x.alasan)+'</small>':'')+'</td><td class="mono">'+esc(x.ref)+'</td><td>'+esc(x.oleh||'-')+'</td><td class="nowrap"><button class="btn ghost sm" data-sr-e="'+i+'">Edit</button></td></tr>'; }).join('')||
        '<tr><td colspan="11" class="empty">Semua pengisian sarana sudah terkirim</td></tr>')+'</tbody></table>';
      $('#srAll').onchange=function(){ ISR.pilih={}; if(this.checked) rows.forEach(function(x){ ISR.pilih[x.client_id]=1; }); draw(); };
      $('#srTbl').querySelectorAll('[data-sr-p]').forEach(function(c){ c.onchange=function(){ var id=rows[+c.dataset.srP].client_id; if(c.checked) ISR.pilih[id]=1; else delete ISR.pilih[id]; draw(); }; });
      $('#srTbl').querySelectorAll('[data-sr-e]').forEach(function(b){ b.onclick=function(){ srEdit(rows[+b.dataset.srE]); }; });
    };
    draw();
  }).catch(function(e){ fail(e); if($('#srTbl')) $('#srTbl').innerHTML='<div class="empty">'+esc(e.message)+'</div>'; });
}
function srEdit(x){
  run('apiSaranaInit',S.token).then(function(R){
    modal('Edit pengisian '+x.unit,'<div class="tf"><div class="tf-g2"><div class="field"><label for="srEf">Diisi dari</label><select id="srEf">'+opt(R.ft,x.ft)+'</select></div>'+fldH('srEc','Unit di SS6',x.cn)+'</div>'+
      '<div class="tf-g2">'+fldH('srEk','KM',x.hm,{num:1})+fldH('srEv','Actual (L)',x.volume,{num:1})+'</div>'+fldH('srEl','Lokasi',x.lokasi)+fldH('srEa','Alasan isi lebih',x.alasan||'')+'<div class="sr-r"><span>Rekomendasi</span><b>'+srN(x.rek)+(x.rek==null?'':' liter')+'</b></div><div class="sr-r"><span>Reference</span><b id="srEr"></b></div></div>',
      '<button class="btn ghost" data-close>Batal</button><span class="sp"></span><button class="btn" id="srEo">Simpan</button>');
    var k=$('#srEk'), ref=function(){ $('#srEr').textContent='S.'+x.shift+'.KM-'+k.value; }; k.oninput=function(){ k.value=k.value.replace(/\D/g,''); ref(); }; ref();
    $('#srEo').onclick=function(){ var b=this, d={client_id:x.client_id,cn:$('#srEc').value.trim(),ft:$('#srEf').value,lokasi:$('#srEl').value.trim(),hm:k.value===''?null:Number(k.value),volume:Number($('#srEv').value.replace(',','.')),alasan:$('#srEa').value.trim()};
      if(!d.cn||d.hm===null||!(d.volume>0)||d.volume>1000){ toast('Unit, KM, dan liter wajib benar (maksimal 1.000 L)'); return; } if(x.rek!=null&&d.volume>x.rek&&!d.alasan){ toast('Isi alasan, karena lebih dari rekomendasi'); return; }
      b.disabled=true; run('apiBelumTerkirimEdit',S.token,d).then(function(){ delete ISR.pilih[x.client_id]; closeModal(); toast('Perubahan '+x.unit+' tersimpan'); pgBelumTerkirim(); }).catch(function(e){ b.disabled=false; fail(e); }); };
  }).catch(fail);
}
if(typeof module!=='undefined'&&module.exports) module.exports={srCariUnit:srCariUnit,srBedaTxt:srBedaTxt};
