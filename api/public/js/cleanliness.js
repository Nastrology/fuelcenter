/* Halaman Cleanliness Filter Fuel (31 Des 2026, mockup disetujui Josep): form per titik mengikuti sheet Cleanliness,
   dashboard dari data asli, harga filter dan target di tab Pengaturan. Server: src/cleanliness.js + cleanliness_core.js.
   Dimuat setelah main.js dan mengganti pgCleanliness di sana; semua nama lain tetap di dalam bungkusan fungsi ini. */
(function(){
var V={tab:'dashboard',form:'TRANSPORTIR',tanggal:'',fshift:1,dari:'',sampai:'',shift:1,j:'',foto:'',no:0};
var FORM=[['TRANSPORTIR','Transportir'],['JALUR','Outlet Jalur'],['UNIT','FT / FS10'],['GANTI_FILTER','Ganti Filter']];
var JL={TRANSPORTIR:'Transportir',JALUR:'Jalur',UNIT:'FT / FS10',GANTI_FILTER:'Ganti Filter'};
var all=function(s,el){ return Array.prototype.slice.call((el||document).querySelectorAll(s)); };
var isJ=function(l){ return /^JALUR/.test(l); };
var uLab=function(u){ return u==='FS10'||isJ(u)?u:'FT '+u; };
var lok=function(r){ return r.jenis==='UNIT'||r.jenis==='GANTI_FILTER'?uLab(r.lokasi):r.lokasi; };
function f1(v){ return v==null?'-':String(Math.round(v*10)/10).replace('.',','); }
/* angka Indonesia: 67.100.000 = 67100000, 88,2 = 88.2 */
function ang(v){ var s=String(v==null?'':v).replace(/\s/g,''); if(!s) return null;
  if(/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s=s.replace(/\./g,'').replace(',','.'); else if(/^\d{1,3}(,\d{3})+$/.test(s)) s=s.replace(/,/g,''); else s=s.replace(',','.');
  var n=Number(s); return isNaN(n)?NaN:n; }
function rAng(id,lab,max){ var v=ang($('#'+id).value); if(v===null) return null; if(isNaN(v)||v<0||(max&&v>max)) throw new Error(lab+(max?' harus angka 0 sampai '+n0(max):' harus angka')); return v; }
function rTri(id,lab){ var v=[1,2,3].map(function(i){ return ang($('#'+id+i).value); }); if(v.every(function(x){ return x===null; })) return null;
  if(v.some(function(x){ return x===null||isNaN(x)||x<1||x>30||x%1; })) throw new Error(lab+' harus lengkap 3 angka, antara 1 dan 30'); return v; }
function selisih(a,b){ return Math.round((Date.parse(b)-Date.parse(a))/864e5); }
function nil(v,t){ return v?'<span class="cl-v">'+v.map(function(x,i){ return '<i'+(t&&x>t[i]?' class="neg"':'')+'>'+f1(x)+'</i>'; }).join('<s>/</s>')+'</span>':'-'; }
function w1(v){ return v==null?'-':f1(v)+'%'; }
function ws(u){ return u.waterBf==null&&u.waterAf==null?'-':w1(u.waterBf)+' / '+w1(u.waterAf); }
function rp(v){ return v==null?'-':'Rp '+Number(v).toFixed(2).replace('.',',')+'/L'; }
function lt(v){ return v==null?'-':n0(v)+' L'; }
function head(t,n){ return '<h3><span>'+t+'</span><span class="note">'+(n||'')+'</span></h3>'; }
function inp(id,lab,v,ph,typ){ return '<div class="field"><label for="'+id+'">'+lab+'</label><input id="'+id+'" type="'+(typ||'text')+'"'+(typ?'':' inputmode="decimal"')+' autocomplete="off" placeholder="'+esc(ph||'')+'" value="'+esc(v==null?'':v)+'"></div>'; }
function txt(id,lab,ph,v){ return '<div class="field"><label for="'+id+'">'+lab+'</label><input id="'+id+'" maxlength="300" autocomplete="off" placeholder="'+esc(ph||'')+'" value="'+esc(v||'')+'"></div>'; }
function pil(id,lab,ops,v){ return '<div class="field"><label for="'+id+'">'+lab+'</label><select id="'+id+'">'+opt(ops,v)+'</select></div>'; }
function tri(id,lab,v){ return '<div class="field"><label for="'+id+'1">'+lab+'</label><div class="cl-tri">'+['4µ','6µ','14µ'].map(function(p,i){ return '<input id="'+id+(i+1)+'" inputmode="numeric" autocomplete="off" aria-label="'+lab+' '+p+'" placeholder="'+p+'" value="'+(v?v[i]:'')+'">'; }).join('')+'</div></div>'; }
var koma=function(v){ return v==null?'':String(v).replace('.',','); };
function coba(fn){ try{ fn(); }catch(e){ fail(e); } }
/* cegah klik dobel selama menunggu server */
function kirim(btn,path,opt,ok){ btn.disabled=true; clApi(path,opt).then(ok).catch(function(e){ btn.disabled=false; fail(e); }); }
function bukaFoto(){ all('[data-clfoto]').forEach(function(b){ b.onclick=function(){
  fetch('/api/cleanliness/foto?f='+encodeURIComponent(b.dataset.clfoto),{headers:{Authorization:'Bearer '+S.token}}).then(function(r){ if(!r.ok) throw new Error('Foto tidak ditemukan'); return r.blob(); })
    .then(function(x){ window.open(URL.createObjectURL(x),'_blank'); }).catch(fail); }; }); }
var btnFoto=function(f){ return f?'<button type="button" class="btn ghost sm" data-clfoto="'+esc(f)+'">Lihat foto</button>':'-'; };
/* hasil fetch dibuang kalau halaman/tab/filter sudah berganti */
function muat(path,fn){ var no=++V.no; $('#clBody').innerHTML='<div class="empty">Memuat…</div>';
  clApi(path).then(function(d){ if(no===V.no&&S.page==='fu-cleanliness'&&$('#clBody')) fn(d); }).catch(function(e){ if(no===V.no&&S.page==='fu-cleanliness'){ $('#clBody').innerHTML='<div class="empty">Gagal memuat.</div>'; fail(e); } }); }

window.pgCleanliness=function(){
  if(!V.tanggal) V.tanggal=fuToday(); if(!V.sampai) V.sampai=fuToday(); if(!V.dari) V.dari=V.sampai.slice(0,7)+'-01';
  var f=V.tab==='form', sh=f?V.fshift:V.shift, tgl=function(id,v){ return '<input type="date" id="'+id+'" value="'+v+'">'; };
  $('#page').innerHTML=pageH('Cleanliness Filter Fuel','','')+
    (V.tab==='set'?'':uiFilter({aria:'Filter cleanliness',fields:(f?[uiFld('Tanggal',tgl('clD',V.tanggal))]:[uiFld('Dari',tgl('clDari',V.dari)),uiFld('Sampai',tgl('clSampai',V.sampai))])
      .concat(V.tab==='data'?uiFld('Jenis','<select id="clJ">'+opt([['','Semua']].concat(FORM),V.j)+'</select>'):uiFld('Shift','<select id="clS">'+opt([[1,'Shift 1'],[2,'Shift 2']],sh)+'</select>'))}))+
    '<div class="tools cl-tabs">'+[['dashboard','Dashboard'],['form','Form Input CL'],['data','Data &amp; Edit/Hapus'],['set','Pengaturan']].map(function(x){
      return '<button type="button" class="btn'+(V.tab===x[0]?'':' ghost')+'" data-cltab="'+x[0]+'">'+x[1]+'</button>'; }).join('')+'</div><div id="clBody"></div>';
  all('[data-cltab]').forEach(function(b){ b.onclick=function(){ V.tab=b.dataset.cltab; pgCleanliness(); }; });
  var on=function(id,fn){ var e=$(id); if(e) e.onchange=function(){ if(!e.value&&id!=='#clJ') return; fn(e.value); pgCleanliness(); }; };
  on('#clD',function(v){ V.tanggal=v; }); on('#clJ',function(v){ V.j=v; }); on('#clS',function(v){ if(f) V.fshift=+v; else V.shift=+v; });
  on('#clDari',function(v){ V.dari=v; if(v>V.sampai) V.sampai=v; }); on('#clSampai',function(v){ V.sampai=v; if(V.dari>v) V.dari=v.slice(0,7)+'-01'; });
  ({dashboard:dash,form:form,data:data,set:sett})[V.tab]();
};

/* ---------- dashboard ---------- */
function grp(title,sub,g,total,lab,pl){
  var cell=function(v,st,ach,n){ return '<td>'+(v?'<b>'+nil(v,g.target)+'</b><br><span class="cl-s">'+chip(st,st==='Good'?'ok':'warn')+'<span>'+f1(ach)+'% · '+n+' sampel</span></span>':'<b>-</b><br>'+esc(st))+'</td>'; };
  return '<div class="card">'+head(title,'Target Cleanliness ≤ '+g.target.join('/')+' · '+sub)+'<div class="tbl-wrap"><table class="dense cl-g"><thead><tr><th>DAILY rata-rata</th><th>WEEKLY rata-rata (7 hari)</th><th>'+pl+' rata-rata</th><th>'+lab+'</th></tr></thead><tbody><tr>'+
    cell(g.daily,g.statusDaily,g.achDaily,g.nDaily)+cell(g.weekly,g.statusWeekly,g.achWeekly,g.nWeekly)+cell(g.mtd,g.statusMtd,g.achMtd,g.nMtd)+'<td><b>'+g.sampleHariIni+' / '+total+'</b></td></tr></tbody></table></div></div>'; }
function unitTbl(us,t){ return us.length?'<div class="tbl-wrap"><table class="dense"><thead><tr><th>Unit</th><th>Tangki asal</th><th>Before</th><th>After</th><th>Water sat. BF / AF</th><th>Foto</th><th>Input oleh</th></tr></thead><tbody>'+
  us.map(function(u){ return '<tr><td><b>'+esc(uLab(u.lokasi))+'</b></td><td>'+esc(u.tangki||'-')+'</td>'+(u.kondisi?'<td colspan="3">'+chip(u.kondisi==='HUJAN'?'Hujan':'Standby','mute')+' tidak sampling</td>':'<td>'+nil(u.before)+'</td><td><b>'+nil(u.nilai,t)+'</b></td><td>'+ws(u)+'</td>')+'<td>'+btnFoto(u.foto)+'</td><td>'+esc(u.by||'')+'</td></tr>'; }).join('')+'</tbody></table></div>'
  :'<div class="empty">Belum ada update CL pada shift ini.</div>'; }
function dash(){ muat('/api/cleanliness?dari='+V.dari+'&sampai='+V.sampai+'&shift='+V.shift,function(d){
  var pl=d.periode.dari===d.periode.sampai.slice(0,7)+'-01'?'MTD':'PERIODE', ft=d.ftDetail, tj=d.costJalur.target, tf=d.costFt.target, tU=d.unit.target;
  var nFt=ftCodes(false).length;
  var jr=d.jalurDetail.map(function(x){ return '<tr><td><b>'+esc(x.lokasi)+'</b>'+(x.merk?'<br>'+esc(x.merk)+' · '+x.jumlahTerpasang+' filter':'')+'</td><td>'+(x.biayaPasang?'Rp '+n0(x.biayaPasang):'-')+'</td><td>'+lt(x.fuelPassJalan)+'</td>'+
    '<td>'+(x.dueLiter==null?'-':x.dueLiter>0?n0(x.dueLiter)+' L lagi':chip('Target tercapai','ok'))+'</td><td>'+(x.gantiTerakhir?fdate(x.gantiTerakhir):'-')+'</td><td>'+(x.lifetimeHari==null?'-':x.lifetimeHari+' Days')+'</td>'+
    '<td>'+lt(x.fuelPassShift)+(x.fuelPassShift!=null&&x.fuelPassShift<=0?'<br>'+chip('Cek totaliser','warn'):'')+'</td><td><b'+(x.costJalan>tj?' class="neg"':'')+'>'+rp(x.costJalan)+'</b></td></tr>'; }).join('')+
    '<tr><td><b>'+esc(ft.lokasi)+'</b></td><td colspan="7">'+(ft.gantiTerakhir?'Ganti terakhir '+fdate(ft.gantiTerakhir)+' · rincian per unit di bawah':'Belum ada ganti filter FT yang tercatat')+'</td></tr>';
  var ov=function(lab,a){ return '<tr><td><b>'+lab+'</b></td><td class="r num">'+a.kali+' kali</td><td class="r num">'+lt(a.fuelPass)+'</td><td class="r num">'+(a.fuelPass&&a.biayaTerhitung?'Rp '+n0(a.biayaTerhitung):'-')+'</td><td class="r num"><b'+(a.costRpL>a.target?' class="neg"':'')+'>'+rp(a.costRpL)+'</b></td></tr>'; };
  var cu=(d.costPerUnit||[]).filter(function(x){ return x.ganti.gantiTerakhir; });
  $('#clBody').innerHTML=(d.belumHarga.length?'<div class="cl-warn">Harga filter '+d.belumHarga.map(esc).join(', ')+' belum diisi, jadi cost Rp/L masih kosong.'+(clCanEdit()?' <button type="button" class="btn ghost sm" id="clGoSet">Isi harga</button>':'')+'</div>':'')+
    '<div class="card">'+head('DASHBOARD CLEANLINESS FUEL','Periode '+fdate(d.periode.dari)+' s/d '+fdate(d.periode.sampai))+'</div>'+
    grp('Transportir (FS Inlet)','Before Filter · 5 sample penerimaan / hari',d.transportir,5,'Sample hari ini',pl)+
    grp('Fuel Storage (Outlet Jalur)','After Filter · Jalur 1 / 2 / 3',d.jalur,3,'Jalur tersample',pl)+
    grp('Fuel Truck &amp; FS10','After Filter · '+nFt+' unit',d.unit,nFt,'Unit tersample',pl)+
    '<div class="card">'+head('Cost Filter Jalur &amp; FT','Target jalur ≤ '+f1(tj)+' · FT ≤ '+f1(tf)+' Rp/L')+'<div class="tbl-wrap"><table class="dense"><thead><tr><th></th><th>Cost</th><th>Fuelpass Filter</th><th>Due</th><th>Ganti Terakhir</th><th>Lifetime Filter</th><th>Fuelpass / shift</th><th>Cost Filter</th></tr></thead><tbody>'+jr+'</tbody></table></div>'+
    '<div class="up-grid cl-grid"><div><h3><span>Cleanliness Daily Jalur</span></h3><table class="dense"><tbody>'+d.dailyJalur.map(function(v,i){ return '<tr><td><b>JALUR '+(i+1)+'</b></td><td>'+nil(v,d.jalur.target)+'</td></tr>'; }).join('')+'</tbody></table></div>'+
    '<div><h3><span>Cleanliness Daily Supplier</span></h3><table class="dense"><tbody>'+[0,1,2,3,4].map(function(i){ return '<tr><td><b>Sample '+(i+1)+'</b></td><td>'+nil(d.dailySupplier[i],d.transportir.target)+'</td></tr>'; }).join('')+'</tbody></table></div></div></div>'+
    '<div class="card">'+head('Overview Cost Filter','Filter yang selesai dipakai di periode ini')+'<div class="tbl-wrap"><table class="dense"><thead><tr><th></th><th class="r">Ganti filter</th><th class="r">Fuel pass</th><th class="r">Biaya</th><th class="r">Cost filter</th></tr></thead><tbody>'+ov('Outlet jalur',d.costJalur)+ov('FT &amp; FS10',d.costFt)+'</tbody></table></div></div>'+
    (cu.length?'<div class="card">'+head('Cost Filter per Unit','')+'<div class="tbl-wrap"><table class="dense"><thead><tr><th>Unit</th><th>Ganti terakhir</th><th>Totaliser</th><th>Fuel pass periode</th><th>Cost filter</th></tr></thead><tbody>'+cu.map(function(x){ var g=x.ganti; return '<tr><td><b>'+esc(uLab(x.lokasi))+'</b></td><td>'+fdate(g.gantiTerakhir)+'</td><td>'+(g.flowmeterTerakhir==null?'-':n0(g.flowmeterTerakhir))+'</td><td>'+lt(g.fuelPass)+'</td><td><b'+(g.costRpL>tf?' class="neg"':'')+'>'+rp(g.costRpL)+'</b></td></tr>'; }).join('')+'</tbody></table></div></div>':'')+
    '<div class="card">'+head('Unit update CL · '+fdate(d.tanggal)+' Shift '+d.shift,'')+unitTbl(d.unitUpdate,tU)+'</div>';
  if($('#clGoSet')) $('#clGoSet').onclick=function(){ V.tab='set'; pgCleanliness(); };
  bukaFoto();
}); }

/* ---------- form ---------- */
function form(){ V.foto=''; muat('/api/cleanliness/form?tanggal='+V.tanggal+'&shift='+V.fshift,gambarForm); }
function gambarForm(d){
  $('#clBody').innerHTML='<div class="seg cl-seg">'+FORM.map(function(x){ return '<button type="button" data-clf="'+x[0]+'"'+(V.form===x[0]?' class="on"':'')+'>'+x[1]+'</button>'; }).join('')+'</div><div id="clF"></div>';
  all('[data-clf]').forEach(function(b){ b.onclick=function(){ V.form=b.dataset.clf; V.foto=''; gambarForm(d); }; });
  ({TRANSPORTIR:fSup,JALUR:fJal,UNIT:fUnit,GANTI_FILTER:fGan})[V.form](d); bukaFoto(); }
var ket=function(){ return fdate(V.tanggal)+' · Shift '+V.fshift; };
function simpan(btn,body,msg){ body.tanggal=V.tanggal; body.shift=V.fshift; kirim(btn,'/api/cleanliness',{method:'POST',body:body},function(){ toast(msg); form(); }); }
/* foto diunggah saat dipilih; tombol simpan menunggu unggahan selesai */
function foto(id,btn){ $('#'+id).onchange=function(){ var f=this.files&&this.files[0]; if(!f) return; var nm=$('#'+id+'Nm'), th=$('#'+id+'Th'), b=$(btn); V.foto='';
  if(!/^image\/(jpeg|png)$/.test(f.type)){ nm.textContent='Foto harus JPEG atau PNG'; return; }
  var rd=new FileReader(); b.disabled=true; nm.textContent='Mengupload…';
  rd.onload=function(){ clApi('/api/cleanliness/foto',{method:'POST',body:{data:rd.result}}).then(function(r){ V.foto=r.foto; nm.textContent=f.name; th.src=rd.result; th.classList.remove('hidden'); })
    .catch(function(e){ nm.textContent='Gagal upload: '+e.message; }).then(function(){ b.disabled=false; }); };
  rd.onerror=function(){ b.disabled=false; nm.textContent='Foto tidak terbaca'; }; rd.readAsDataURL(f); }; }
function fSup(d){ var t=d.setting.target.TRANSPORTIR, r=d.transportir;
  $('#clF').innerHTML='<div class="card cl-f">'+head('Transportir FS Inlet · sample ke-'+(r.length+1),ket()+' · target ≤ '+t.join('/'))+'<div class="cl-fg">'+txt('sU','No unit','Contoh 53')+tri('sA','Nilai CL')+inp('sW','Water saturation (%)')+'</div>'+fotoRowHtml('sF','Foto kebersihan solar')+'<div class="cl-act"><button type="button" class="btn" id="sSave">Simpan</button></div></div>'+
    '<div class="card">'+head('Sample hari ini',r.length+' / 5')+(r.length?'<div class="tbl-wrap"><table class="dense"><thead><tr><th>Sample</th><th>No unit</th><th>Nilai CL</th><th>Water sat.</th><th>Shift</th><th>Foto</th></tr></thead><tbody>'+r.map(function(x,i){ return '<tr><td>'+(i+1)+'</td><td><b>'+esc(x.lokasi==='TRANSPORTIR'?'-':x.lokasi)+'</b></td><td>'+nil(x.nilai,t)+'</td><td>'+w1(x.waterAf)+'</td><td>'+x.shift+'</td><td>'+btnFoto(x.foto)+'</td></tr>'; }).join('')+'</tbody></table></div>':'<div class="empty">Belum ada sample.</div>')+'</div>';
  foto('sF','#sSave');
  $('#sSave').onclick=function(){ var b=this; coba(function(){ var u=$('#sU').value.trim(); if(!u) throw new Error('No unit wajib diisi'); var a=rTri('sA','Nilai CL'); if(!a) throw new Error('Nilai CL wajib diisi');
    simpan(b,{jenis:'TRANSPORTIR',lokasi:u,nilai:a,waterAf:rAng('sW','Water saturation',100),foto:V.foto},'Sample transportir tersimpan'); }); }; }
function fJal(d){ var t=d.setting.target.JALUR;
  $('#clF').innerHTML='<div class="up-grid cl-grid">'+d.jalur.map(function(o,n){ n++; var i='j'+n, x=o.isi, p=o.sebelum, g=(d.ganti[o.lokasi]||[]).slice(-1)[0];
    var h=head('Outlet Jalur '+n,g?esc(g.merk?g.merk+' · ':'')+selisih(g.tanggal,V.tanggal)+' hari':'');
    if(x) return '<div class="card u-m0 cl-f">'+h+'<p class="cl-ok">'+chip('Sudah tersimpan','ok')+'</p><table class="dense"><tbody><tr><td>Totaliser</td><td class="r num"><b>'+(x.totaliser==null?'-':n0(x.totaliser))+'</b></td></tr><tr><td>Fuel pass shift</td><td class="r num">'+(p&&x.totaliser!=null?lt(x.totaliser-p.totaliser):'-')+'</td></tr><tr><td>Tangki</td><td class="r">'+esc(x.tangki||'-')+'</td></tr><tr><td>Before</td><td class="r">'+nil(x.before)+'</td></tr><tr><td>After</td><td class="r"><b>'+nil(x.nilai,t)+'</b></td></tr><tr><td>Water sat. BF / AF</td><td class="r">'+ws(x)+'</td></tr></tbody></table>'+(d.canEdit?'<div class="cl-act"><button type="button" class="btn ghost" data-clj="'+(n-1)+'">Edit</button></div>':'')+'</div>';
    return '<div class="card u-m0 cl-f" data-cljal="'+n+'">'+h+'<div class="cl-2">'+inp(i+'m','Totaliser sekarang','','Wajib')+pil(i+'t','Tangki',mtCodes(),p&&p.tangki)+'</div>'+
      '<p class="cl-calc">Shift lalu <b>'+(p?n0(p.totaliser):'-')+'</b><br>Fuel pass <b id="'+i+'p">-</b></p><div class="hidden" id="'+i+'q">'+txt(i+'r','Alasan totaliser','Contoh: jalur tidak dipakai')+'</div>'+
      '<label class="cl-ck"><input type="checkbox" id="'+i+'c"> Ada sampling</label><div class="hidden" id="'+i+'s">'+tri(i+'b','Before filter')+tri(i+'a','After filter')+'<div class="cl-2">'+inp(i+'wb','Water sat. before (%)')+inp(i+'wa','Water sat. after (%)')+'</div></div>'+
      '<details class="cl-op"><summary>RPM, LPM, pressure (opsional)</summary><div class="cl-3">'+inp(i+'rpm','RPM')+inp(i+'lpm','LPM')+inp(i+'bar','Bar')+'</div></details>'+
      '<div class="cl-act"><button type="button" class="btn" data-clsj>Simpan Jalur '+n+'</button></div></div>'; }).join('')+'</div>';
  all('[data-clj]').forEach(function(b){ b.onclick=function(){ edit(d.jalur[+b.dataset.clj].isi,d.setting); }; });
  all('[data-cljal]').forEach(function(c){ var n=+c.dataset.cljal, i='j'+n, p=d.jalur[n-1].sebelum;
    /* janggal = alasan wajib; paksa=true saat server menolak karena shift sesudahnya sudah terisi */
    var cek=function(paksa){ var m=ang($('#'+i+'m').value), s=m!=null&&!isNaN(m)&&p?m-p.totaliser:null, a=s!=null&&(s<=0||s>500000); $('#'+i+'p').textContent=lt(s); $('#'+i+'p').className=a?'neg':''; $('#'+i+'q').classList.toggle('hidden',!(a||paksa===true)); return a; };
    $('#'+i+'m').oninput=cek; $('#'+i+'c').onchange=function(){ $('#'+i+'s').classList.toggle('hidden',!this.checked); };
    var b=c.querySelector('[data-clsj]');
    b.onclick=function(){ coba(function(){ var m=rAng(i+'m','Totaliser'); if(m===null) throw new Error('Totaliser Jalur '+n+' wajib diisi');
      var tampil=!$('#'+i+'q').classList.contains('hidden'), r={jenis:'JALUR',lokasi:'JALUR '+n,totaliser:m,tangki:$('#'+i+'t').value,ket:tampil?$('#'+i+'r').value.trim():''};
      if(cek()&&!r.ket) throw new Error('Totaliser janggal dibanding shift lalu. Cek lagi, atau isi alasannya.'); if(tampil) $('#'+i+'q').classList.remove('hidden');
      if($('#'+i+'c').checked){ r.before=rTri(i+'b','Before filter'); r.nilai=rTri(i+'a','After filter'); if(!r.nilai) throw new Error('After filter wajib diisi kalau ada sampling'); r.waterBf=rAng(i+'wb','Water saturation',100); r.waterAf=rAng(i+'wa','Water saturation',100); }
      [['rpm','RPM'],['lpm','LPM'],['bar','Pressure']].forEach(function(z){ r[z[0]]=rAng(i+z[0],z[1]); });
      r.tanggal=V.tanggal; r.shift=V.fshift; b.disabled=true;
      clApi('/api/cleanliness',{method:'POST',body:r}).then(function(){ toast('Jalur '+n+' tersimpan'); var x=isian(n); muatJalur(x); }).catch(function(e){ b.disabled=false; if(/alasannya/.test(e.message)) $('#'+i+'q').classList.remove('hidden'); fail(e); }); }); }; }); }
/* simpan satu jalur tidak boleh menghapus isian jalur lain yang belum disimpan */
function isian(kecuali){ var o=[]; all('[data-cljal]').forEach(function(c){ if(+c.dataset.cljal!==kecuali) all('input,select',c).forEach(function(e){ if(e.id) o.push([e.id,e.type==='checkbox'?e.checked:e.value]); }); }); return o; }
function muatJalur(x){ clApi('/api/cleanliness/form?tanggal='+V.tanggal+'&shift='+V.fshift).then(function(d){ if(S.page!=='fu-cleanliness'||V.tab!=='form'||V.form!=='JALUR') return; gambarForm(d);
  x.forEach(function(v){ var e=$('#'+v[0]); if(!e) return; if(typeof v[1]==='boolean'){ e.checked=v[1]; e.onchange(); } else { e.value=v[1]; if(e.oninput) e.oninput(); } }); }).catch(fail); }
function fUnit(d){ var t=d.setting.target.UNIT, ada=d.unit.map(function(x){ return x.lokasi; }), k='';
  $('#clF').innerHTML='<div class="card cl-f">'+head('FT / FS10 per unit',ket()+' · target ≤ '+t.join('/'))+'<div class="cl-fg">'+pil('uU','Unit',[['','Pilih unit']].concat(ftCodes(false).filter(function(u){ return ada.indexOf(u)<0; }).map(function(u){ return [u,uLab(u)]; })))+pil('uT','Tangki asal',mtCodes())+
    '<div class="field"><label>Kondisi</label><div class="seg" id="uK">'+[['','Sampling'],['HUJAN','Hujan'],['STANDBY','Standby']].map(function(x){ return '<button type="button" data-k="'+x[0]+'"'+(x[0]?'':' class="on"')+'>'+x[1]+'</button>'; }).join('')+'</div></div></div>'+
    '<div id="uS"><div class="cl-fg c4">'+tri('uB','Before filter')+tri('uA','After filter')+inp('uWb','Water sat. before (%)')+inp('uWa','Water sat. after (%)')+'</div>'+fotoRowHtml('uF','Foto kebersihan solar')+'</div><div class="cl-act"><button type="button" class="btn" id="uSave">Simpan</button></div></div>'+
    '<div class="card">'+head('Unit shift ini',d.unit.length+' unit')+unitTbl(d.unit,t)+'</div>';
  foto('uF','#uSave');
  all('#uK button').forEach(function(b){ b.onclick=function(){ k=b.dataset.k; all('#uK button').forEach(function(x){ x.classList.toggle('on',x===b); }); $('#uS').classList.toggle('hidden',!!k); }; });
  $('#uSave').onclick=function(){ var b=this; coba(function(){ var u=$('#uU').value; if(!u) throw new Error('Pilih unit dulu'); var r={jenis:'UNIT',lokasi:u,tangki:$('#uT').value};
    if(k) r.kondisi=k; else { r.before=rTri('uB','Before filter'); r.nilai=rTri('uA','After filter'); if(!r.nilai) throw new Error('After filter wajib diisi'); r.waterBf=rAng('uWb','Water saturation',100); r.waterAf=rAng('uWa','Water saturation',100); r.foto=V.foto; }
    simpan(b,r,uLab(u)+' tersimpan'); }); }; }
function merks(set){ var o=['SWI/NGC','HYDAC']; set.harga.forEach(function(h){ if(o.indexOf(h.merk)<0) o.push(h.merk); }); return o; }
function hargaDi(set,m,t){ var h=set.harga.filter(function(x){ return x.merk===m&&x.mulai<=t; }).sort(function(a,b){ return a.mulai<b.mulai?-1:1; }).pop(); return h?h.harga:null; }
function fGan(d){ var set=d.setting, L=[1,2,3].map(function(n){ return ['JALUR '+n,'Jalur '+n]; }).concat(ftCodes(false).map(function(u){ return [u,uLab(u)]; }));
  $('#clF').innerHTML='<div class="card cl-f">'+head('Ganti Filter',ket())+'<div class="cl-fg c4">'+pil('gL','Lokasi',L)+pil('gM','Merk filter baru',merks(set))+inp('gQ','Jumlah filter',set.jumlah.JALUR)+inp('gT','Totaliser saat ganti','','Wajib')+'</div>'+
    '<div class="cl-fg"><div class="field"><label for="gH">Harga per filter</label><input id="gH" readonly></div>'+txt('gK','Keterangan','Opsional')+'<div class="hidden" id="gAq">'+txt('gA','Alasan totaliser')+'</div></div><div id="gP" class="tbl-wrap"></div><div class="cl-act"><button type="button" class="btn" id="gSave">Simpan</button></div></div><div class="card"><h3><span id="gR"></span></h3><div id="gB"></div></div>';
  var cek=function(){ var l=$('#gL').value, w=d.ganti[l]||[], p=w[w.length-1], m=ang($('#gT').value), h=hargaDi(set,$('#gM').value,V.tanggal), s=p&&p.flowmeter!=null&&m!=null&&!isNaN(m)?m-p.flowmeter:null, a=s!=null&&s<=0;
    $('#gH').value=h?n0(h):'Belum diisi di Pengaturan'; $('#gAq').classList.toggle('hidden',!a);
    var hp=p&&p.merk?hargaDi(set,p.merk,p.tanggal):null;
    $('#gP').innerHTML=p?'<table class="dense"><thead><tr><th>Filter yang dilepas</th><th>Dipasang</th><th>Totaliser pasang</th><th>Lifetime</th><th>Fuel pass</th><th>Cost</th></tr></thead><tbody><tr><td><b>'+esc(p.merk||'-')+'</b> · '+(p.jumlahFilter||'-')+' filter</td><td>'+fdate(p.tanggal)+'</td><td>'+(p.flowmeter==null?'-':n0(p.flowmeter))+'</td><td>'+selisih(p.tanggal,V.tanggal)+' hari</td><td'+(a?' class="neg"':'')+'>'+lt(s)+'</td><td>'+rp(hp&&s>0?hp*p.jumlahFilter/s:null)+'</td></tr></tbody></table>':'<p class="note one">Belum ada ganti filter sebelumnya di lokasi ini.</p>';
    $('#gR').textContent='Riwayat ganti filter '+uLab(l); var tr=set.targetRp[isJ(l)?'JALUR':'FT'];
    $('#gB').innerHTML=w.length?'<div class="tbl-wrap"><table class="dense"><thead><tr><th>Tanggal ganti</th><th>Filter dilepas</th><th>Filter dipasang</th><th>Totaliser</th><th>Lifetime</th><th>Fuel pass</th><th>Cost</th></tr></thead><tbody>'+w.slice().reverse().map(function(g){ return '<tr><td>'+fdate(g.tanggal)+'</td><td>'+esc(g.merkLama||'-')+'</td><td><b>'+esc(g.merk||'-')+'</b></td><td>'+(g.flowmeter==null?'-':n0(g.flowmeter))+'</td><td>'+(g.tanggalPasang?selisih(g.tanggalPasang,g.tanggal)+' hari':'-')+'</td><td>'+lt(g.fuelPass)+'</td><td'+(g.costRpL>tr?' class="neg"':'')+'>'+rp(g.costRpL)+'</td></tr>'; }).join('')+'</tbody></table></div>':'<div class="empty">Belum ada data.</div>';
    return {l:l,a:a}; };
  $('#gL').onchange=function(){ $('#gQ').value=set.jumlah[isJ(this.value)?'JALUR':'FT']; cek(); }; $('#gM').onchange=cek; $('#gT').oninput=cek; cek();
  $('#gSave').onclick=function(){ var b=this; coba(function(){ var tampil=!$('#gAq').classList.contains('hidden'), k=cek(), q=rAng('gQ','Jumlah filter',100), m=rAng('gT','Totaliser'); if(!q||q%1) throw new Error('Jumlah filter harus 1 sampai 100'); if(m===null) throw new Error('Totaliser saat ganti wajib diisi');
    if(tampil) $('#gAq').classList.remove('hidden'); var al=tampil?$('#gA').value.trim():''; if(k.a&&!al) throw new Error('Totaliser harus lebih besar dari waktu pasang. Cek lagi, atau isi alasannya.');
    b.disabled=true; clApi('/api/cleanliness',{method:'POST',body:{jenis:'GANTI_FILTER',tanggal:V.tanggal,shift:V.fshift,lokasi:k.l,merk:$('#gM').value,jumlahFilter:q,flowmeter:m,ket:$('#gK').value.trim(),alasanFlowmeter:al}})
      .then(function(){ toast('Ganti filter tersimpan, fuel pass mulai dari nol'); form(); }).catch(function(e){ b.disabled=false; if(/alasan/.test(e.message)) $('#gAq').classList.remove('hidden'); fail(e); }); }); }; }

/* ---------- data ---------- */
function data(){ muat('/api/cleanliness/records?dari='+V.dari+'&sampai='+V.sampai,function(d){
  var can=!!d.canEdit&&clCanEdit(), R=d.records.filter(function(r){ return !V.j||r.jenis===V.j; }), T=d.setting.target;
  $('#clBody').innerHTML='<div class="card tc">'+head('Data Cleanliness &amp; Ganti Filter',R.length+' data')+(R.length?'<div class="tbl-wrap u-h520"><table class="dense"><thead><tr><th>Tanggal</th><th>Jenis</th><th>Lokasi</th><th>Before</th><th>After / CL</th><th>Water sat. BF / AF</th><th>Totaliser</th><th>Fuel pass</th><th>Keterangan</th><th>Input oleh</th>'+(can?'<th>Aksi</th>':'')+'</tr></thead><tbody>'+
    R.map(function(r,i){ var g=r.jenis==='GANTI_FILTER', m=g?r.flowmeter:r.totaliser, k=[r.ket,g&&r.alasanFlowmeter!==r.ket?r.alasanFlowmeter:''].filter(Boolean).map(esc).join('<br>');
      return '<tr><td>'+fdate(r.tanggal)+'<br>Shift '+r.shift+'</td><td>'+JL[r.jenis]+'</td><td><b>'+esc(lok(r))+'</b></td>'+(g?'<td colspan="3">'+(r.merk?esc(r.merk)+' · ':'')+(r.jumlahFilter||'-')+' filter'+(!r.merk&&r.biaya?' · Rp '+n0(r.biaya):'')+'</td>':'<td>'+nil(r.before)+'</td><td><b>'+nil(r.nilai,T[r.jenis])+'</b></td><td>'+ws(r)+'</td>')+
        '<td class="r num">'+(m==null?'-':n0(m))+'</td><td class="r num'+(r.fuelPass!=null&&r.fuelPass<=0?' neg':'')+'">'+lt(r.fuelPass)+'</td><td>'+(r.kondisi?chip(r.kondisi==='HUJAN'?'Hujan':'Standby','mute'):k)+(r.foto?(k?'<br>':'')+btnFoto(r.foto):'')+'</td><td>'+esc(r.by||'')+(r.editedBy?'<br>edit: '+esc(r.editedBy):'')+'</td>'+
        (can?'<td class="cl-nw"><button type="button" class="btn ghost sm" data-cled="'+i+'">Edit</button><button type="button" class="btn ghost sm" data-cldl="'+i+'">Hapus</button></td>':'')+'</tr>'; }).join('')+'</tbody></table></div>':'<div class="empty">Tidak ada data pada periode ini.</div>')+'</div>';
  all('[data-cled]').forEach(function(b){ b.onclick=function(){ edit(R[+b.dataset.cled],d.setting); }; });
  all('[data-cldl]').forEach(function(b){ b.onclick=function(){ hapus(R[+b.dataset.cldl]); }; }); bukaFoto();
}); }
function hapus(r){ modal('Hapus '+JL[r.jenis]+' · '+lok(r),'<div class="cl-md"><p>'+fdate(r.tanggal)+' Shift '+r.shift+'</p>'+txt('eR','Alasan','Wajib')+'</div>','<button class="btn ghost" data-close>Batal</button><button class="btn" id="eOk">Hapus</button>');
  $('#eOk').onclick=function(){ var a=$('#eR').value.trim(); if(!a) return toast('Alasan wajib diisi'); kirim(this,'/api/cleanliness/'+encodeURIComponent(r.id),{method:'DELETE',body:{alasan:a}},function(){ closeModal(); toast('Data dihapus'); pgCleanliness(); }); }; }
function edit(r,set){ var g=r.jenis==='GANTI_FILTER', j=r.jenis==='JALUR', s=r.jenis==='TRANSPORTIR', u=r.jenis==='UNIT', m=g?r.flowmeter:r.totaliser, lama=g&&!r.merk;
  var ops=g?[1,2,3].map(function(n){ return 'JALUR '+n; }).concat(ftCodes(false)):j?['JALUR 1','JALUR 2','JALUR 3']:u?ftCodes(false):[]; if(ops.length&&ops.indexOf(r.lokasi)<0) ops.push(r.lokasi);
  modal('Edit '+JL[r.jenis]+' · '+lok(r),'<div class="cl-md"><div class="cl-3">'+inp('eD','Tanggal',r.tanggal,'','date')+pil('eS','Shift',[1,2],r.shift)+(s?txt('eL','No unit','',r.lokasi):pil('eL','Lokasi',ops.map(function(x){ return [x,uLab(x)]; }),r.lokasi))+'</div>'+
    (g?'<div class="cl-2">'+pil('eM','Merk',(lama?[['','Belum dicatat']]:[]).concat(merks(set).concat(r.merk&&merks(set).indexOf(r.merk)<0?[r.merk]:[])),r.merk)+inp('eQ','Jumlah filter',r.jumlahFilter)+'</div>':'')+(g||j?inp('eT','Totaliser',m==null?'':n0(m)):'')+
    (j||u?'<div class="cl-2">'+pil('eK','Tangki',[['','-']].concat(mtCodes(),r.tangki&&mtCodes().indexOf(r.tangki)<0?[r.tangki]:[]),r.tangki)+(u?pil('eN','Kondisi',[['','Sampling'],['HUJAN','Hujan'],['STANDBY','Standby']],r.kondisi):'')+'</div>':'')+
    (g?'':(s?'':tri('eB','Before filter',r.before))+tri('eA',s?'Nilai CL':'After filter',r.nilai)+'<div class="cl-2">'+(s?'':inp('eWb','Water sat. before (%)',koma(r.waterBf)))+inp('eWa',s?'Water saturation (%)':'Water sat. after (%)',koma(r.waterAf))+'</div>')+txt('eR','Alasan edit','Wajib')+'</div>',
    '<button class="btn ghost" data-close>Batal</button><button class="btn" id="eOk">Simpan</button>');
  $('#eOk').onclick=function(){ var b=this; coba(function(){ var a=$('#eR').value.trim(); if(!a) throw new Error('Alasan edit wajib diisi'); if(!$('#eD').value) throw new Error('Tanggal wajib diisi');
    var n={tanggal:$('#eD').value,shift:+$('#eS').value,lokasi:$('#eL').value.trim()||r.lokasi,alasan:a};
    if(g){ n.merk=$('#eM').value; n.jumlahFilter=rAng('eQ','Jumlah filter',100); if(!n.jumlahFilter||n.jumlahFilter%1) throw new Error('Jumlah filter harus 1 sampai 100'); n.flowmeter=rAng('eT','Totaliser'); if(n.flowmeter===null&&n.merk) throw new Error('Totaliser wajib diisi'); }
    else { if(j) n.totaliser=rAng('eT','Totaliser'); n.nilai=rTri('eA',s?'Nilai CL':'After filter'); n.waterAf=rAng('eWa','Water saturation',100); if(!s){ n.before=rTri('eB','Before filter'); n.waterBf=rAng('eWb','Water saturation',100); n.tangki=$('#eK').value; }
      if(j&&n.totaliser===null&&r.totaliser!=null) throw new Error('Totaliser wajib diisi'); if(s&&!n.nilai) throw new Error('Nilai CL wajib diisi');
      if(u){ n.kondisi=$('#eN').value; if(n.kondisi){ n.nilai=n.before=n.waterBf=n.waterAf=null; } else if(!n.nilai) throw new Error('After filter wajib diisi'); } }
    kirim(b,'/api/cleanliness/'+encodeURIComponent(r.id),{method:'PUT',body:n},function(){ closeModal(); toast('Perubahan tersimpan'); pgCleanliness(); }); }); }; }

/* ---------- pengaturan ---------- */
function sett(){ muat('/api/cleanliness/pengaturan',function(d){ var s=d.setting, can=!!d.canEdit&&clCanEdit(), q=s.jumlah.JALUR;
  var H=s.harga.slice().sort(function(a,b){ return a.merk===b.merk?(a.mulai<b.mulai?1:-1):a.merk<b.merk?-1:1; });
  $('#clBody').innerHTML='<div class="card cl-f">'+head('Harga Filter',can?'':'Ubah khusus ADMIN/SCM/GL Mode General')+(H.length?'<div class="tbl-wrap"><table class="dense"><thead><tr><th>Merk</th><th class="r">Harga per filter</th><th class="r">Per jalur ('+q+' filter)</th><th>Berlaku mulai</th>'+(can?'<th>Aksi</th>':'')+'</tr></thead><tbody>'+
    H.map(function(h,i){ return '<tr><td><b>'+esc(h.merk)+'</b></td><td class="r num">Rp '+n0(h.harga)+'</td><td class="r num">Rp '+n0(h.harga*q)+'</td><td>'+fdate(h.mulai)+'</td>'+(can?'<td><button type="button" class="btn ghost sm" data-clhx="'+i+'">Hapus</button></td>':'')+'</tr>'; }).join('')+'</tbody></table></div>':'<div class="empty">Harga filter belum diisi.</div>')+
    (can?'<div class="cl-fg c4 cl-mt"><div class="field"><label for="hM">Merk</label><input id="hM" list="hL" maxlength="40" autocomplete="off" value="SWI/NGC"><datalist id="hL">'+merks(s).map(function(m){ return '<option>'+esc(m)+'</option>'; }).join('')+'</datalist></div>'+inp('hH','Harga per filter (Rp)')+inp('hD','Berlaku mulai','','','date')+'<div class="field cl-end"><button type="button" class="btn" id="hS">Simpan harga</button></div></div>':'')+'</div>'+
    '<div class="card cl-f">'+head('Target','')+'<div class="cl-fg">'+tri('tT','Transportir ≤',s.target.TRANSPORTIR)+tri('tJ','Outlet jalur ≤',s.target.JALUR)+tri('tU','FT / FS10 ≤',s.target.UNIT)+'</div><div class="cl-fg c4">'+inp('tRj','Cost jalur (Rp/L)',koma(s.targetRp.JALUR))+inp('tRf','Cost FT (Rp/L)',koma(s.targetRp.FT))+inp('tQj','Filter per jalur',s.jumlah.JALUR)+inp('tQf','Filter per FT',s.jumlah.FT)+'</div>'+(can?'<div class="cl-act"><button type="button" class="btn" id="tS">Simpan target</button></div>':'')+'</div>';
  if(!can){ all('#clBody input').forEach(function(e){ e.disabled=true; }); return; }
  var put=function(b,body,msg){ kirim(b,'/api/cleanliness/pengaturan',{method:'PUT',body:body},function(){ closeModal(); toast(msg); pgCleanliness(); }); };
  /* harga pertama satu merk berlaku sejak awal tahun supaya filter yang sudah terpasang ikut terhitung; perubahan harga mulai hari ini */
  var tglHarga=function(){ var m=$('#hM').value.trim().toUpperCase(); $('#hD').value=s.harga.some(function(x){ return x.merk===m; })?fuToday():fuToday().slice(0,4)+'-01-01'; }; $('#hM').onchange=tglHarga; tglHarga();
  $('#hS').onclick=function(){ var b=this; coba(function(){ var m=$('#hM').value.trim().toUpperCase().replace(/\s+/g,' '), h=rAng('hH','Harga'), t=$('#hD').value; if(!m) throw new Error('Merk wajib diisi'); if(!h) throw new Error('Harga wajib diisi'); if(!t) throw new Error('Tanggal berlaku wajib diisi');
    put(b,{harga:s.harga.filter(function(x){ return !(x.merk===m&&x.mulai===t); }).concat({merk:m,harga:h,mulai:t})},'Harga '+m+' tersimpan, cost ikut dihitung ulang'); }); };
  all('[data-clhx]').forEach(function(b){ b.onclick=function(){ var x=H[+b.dataset.clhx]; modal('Hapus harga '+x.merk,'<p>Rp '+n0(x.harga)+', berlaku mulai '+fdate(x.mulai)+'</p>','<button class="btn ghost" data-close>Batal</button><button class="btn" id="eOk">Hapus</button>');
    $('#eOk').onclick=function(){ put(this,{harga:s.harga.filter(function(y){ return y!==x; })},'Harga dihapus'); }; }; });
  $('#tS').onclick=function(){ var b=this; coba(function(){ var a=rTri('tT','Target transportir'), j=rTri('tJ','Target jalur'), u=rTri('tU','Target FT'), v=[['tRj','Target cost jalur'],['tRf','Target cost FT'],['tQj','Filter per jalur'],['tQf','Filter per FT']].map(function(x){ return rAng(x[0],x[1]); }); if(!a||!j||!u||v.some(function(x){ return !x; })) throw new Error('Semua target wajib diisi');
    put(b,{target:{TRANSPORTIR:a,JALUR:j,UNIT:u},targetRp:{JALUR:v[0],FT:v[1]},jumlah:{JALUR:v[2],FT:v[3]}},'Target tersimpan'); }); };
}); }
})();
