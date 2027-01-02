/* Monitoring Presisi Flowmeter: report per FT, semua FT aktif tampil walau belum input. */
var FMFT={dari:'',sampai:'',shift:'0',cari:'',rows:[]};
function fmN(v){return v==null?'-':Number(v).toLocaleString('id-ID');}
function pgFlowmeterFt(){
  var t=new Date(Date.now()+8*3600e3).toISOString().slice(0,10);
  if(!FMFT.dari){FMFT.dari=t;FMFT.sampai=t;}
  $('#page').innerHTML=pageH('Monitoring Presisi Flowmeter','','')+
  '<div class="card" style="padding:12px;margin-bottom:12px;display:flex;gap:8px;flex-wrap:wrap;align-items:end">'+
  '<div class="field" style="margin:0"><label>Dari</label><input type="date" id="fmDari" value="'+FMFT.dari+'"></div>'+
  '<div class="field" style="margin:0"><label>Sampai</label><input type="date" id="fmSampai" value="'+FMFT.sampai+'"></div>'+
  '<div class="field" style="margin:0"><label>Shift</label><select id="fmShift"><option value="0">Semua</option><option value="1">1</option><option value="2">2</option></select></div>'+
  '<div class="field" style="margin:0;flex:1;min-width:180px"><label>Filter tabel</label><input type="search" id="fmCari" placeholder="Cari FT / status / input" value="'+esc(FMFT.cari)+'"></div>'+
  '<button type="button" class="btn acc" id="fmCsv">Export</button></div>'+
  '<div id="fmRingkas" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px"></div>'+
  '<div id="fmIsi"><div class="empty">Memuat…</div></div>';
  $('#fmShift').value=FMFT.shift;
  var fmUbah=function(){FMFT.dari=$('#fmDari').value;FMFT.sampai=$('#fmSampai').value;FMFT.shift=$('#fmShift').value;fmAmbil();};
  $('#fmDari').onchange=fmUbah;$('#fmSampai').onchange=fmUbah;$('#fmShift').onchange=fmUbah;
  $('#fmCari').oninput=function(){FMFT.cari=this.value;fmRender();};
  $('#fmCsv').onclick=fmExportCsv;
  fmAmbil();
}
function fmKartu(judul,nilai,warna,bg){
  warna=warna||'#0f172a';bg=bg||'#f1f5f9';
  return '<div class="card" style="padding:10px 14px;min-width:130px;flex:1;background:'+bg+';border-left:5px solid '+warna+'"><div style="color:#475569;font-size:12px;font-weight:700">'+judul+'</div>'+
  '<div style="font-size:22px;font-weight:800;color:'+warna+'">'+nilai+'</div></div>';
}
function fmRowsTampil(){
  var q=String(FMFT.cari||'').trim().toLowerCase();
  if(!q)return FMFT.rows;
  return FMFT.rows.filter(function(x){return [x.tanggal,x.ft,x.shift,x.status,x.input_by].join(' ').toLowerCase().indexOf(q)>=0;});
}
function fmAmbil(){
  run('apiFlowmeterFtList',S.token,{dari:FMFT.dari,sampai:FMFT.sampai,shift:FMFT.shift}).then(function(R){
    if(S.page!=='fu-flowmeter-ft')return;
    FMFT.rows=R.rows;var g=R.ringkas||{};
    $('#fmRingkas').innerHTML=fmKartu('Total baris FT',fmN(g.totalFt),'#1d4ed8','#dbeafe')+fmKartu('Sudah input',fmN(g.sudah),'#0b7a43','#dcfce7')+
      fmKartu('Belum input',fmN(g.belum),'#b45309','#fef3c7')+fmKartu('Cocok SS6',fmN(g.cocok),'#0b7a43','#dcfce7')+
      fmKartu('Selisih SS6',fmN(g.selisih),'#c81e1e','#fee2e2')+fmKartu('Qty Flow (L)',fmN(g.qtyFlow),'#6d28d9','#ede9fe')+fmKartu('SS6 DA03 (L)',fmN(g.ss6),'#0e7490','#cffafe');
    fmRender();
  }).catch(function(e){fail(e);if($('#fmIsi'))$('#fmIsi').innerHTML='<div class="empty">'+esc(e.message)+'</div>';});
}
function fmRender(){
    if(!$('#fmIsi'))return;
    var rows=fmRowsTampil();
    var h='<div class="card tc"><table><thead><tr><th>Tanggal</th><th>FT</th><th>Shift</th><th>Flow Awal</th><th>Flow Akhir</th><th>Qty Flow</th><th>Rekap Daily</th><th>SS6 DA03</th><th>Selisih SS6 DA03</th><th>Status</th><th>Foto</th><th>Input</th></tr></thead><tbody>';
    h+=rows.map(function(x){
      var warna=(x.status==='Cocok'||x.status==='Cocok (geser shift)')?'#0b7a43':x.status==='Selisih'?'#c81e1e':'#b45309';
      var foto=x.id?'<button type="button" class="btn" data-fmfoto="'+x.id+'|akhir">Flowmeter Akhir</button>'+
        (x.sounding_depan?' <button type="button" class="btn" data-fmfoto="'+x.id+'|sounding-depan">Sounding Depan</button>':'')+
        (x.sounding_belakang?' <button type="button" class="btn" data-fmfoto="'+x.id+'|sounding-belakang">Sounding Belakang</button>':''):'-';
      return '<tr data-fmrow="'+(x.id||'')+'" data-fmkey="'+esc(x.ft)+'|'+esc(x.tanggal)+'|'+x.shift+'" title="'+(x.id?'Klik untuk edit':'Klik untuk input')+'" style="cursor:pointer"><td>'+esc(x.tanggal)+'</td><td><b>'+esc(x.ft)+'</b></td><td>'+x.shift+'</td><td>'+fmN(x.rekapAwal)+'</td><td>'+fmN(x.rekapAkhir)+'</td><td><b>'+fmN(x.rekapQty)+'</b></td><td>'+fmN(x.rekapDaily)+'</td><td>'+fmN(x.ss6)+'</td><td>'+fmN(x.selisihSs6)+'</td>'+
      '<td><span style="color:'+warna+';font-weight:800">'+esc(x.status)+'</span></td><td>'+foto+'</td><td>'+esc(x.input_by||'-')+'</td>'+
      '</tr>';
    }).join('');
    if(!rows.length)h+='<tr><td colspan="12" style="text-align:center;color:#64748b">Tidak ada data sesuai filter</td></tr>';
    $('#fmIsi').innerHTML=h+'</tbody></table></div>';
    $('#fmIsi').querySelectorAll('[data-fmrow]').forEach(function(tr){tr.onclick=function(e){
      if(e.target.closest('[data-fmfoto]'))return;
      var x=FMFT.rows.filter(function(r){return (r.ft+'|'+r.tanggal+'|'+r.shift)===tr.dataset.fmkey;})[0];
      if(x){ if(x.id)fmEdit(x); else fmInput(x); }};});
    $('#fmIsi').querySelectorAll('[data-fmfoto]').forEach(function(b){b.onclick=function(){
      var p=b.dataset.fmfoto.split('|');
      fetch('/api/flowmeter-ft/foto/'+p[0]+'/'+p[1],{headers:{Authorization:'Bearer '+S.token}})
        .then(function(r){if(!r.ok)throw new Error('Foto tidak bisa dibuka');return r.blob();})
        .then(function(bl){window.open(URL.createObjectURL(bl),'_blank');})
        .catch(function(e){fail(e);});
    };});
}
function fmExportCsv(){
  var kepala=['Tanggal','FT','Shift','Flow Awal','Flow Akhir','Qty Flow','Rekap Daily','SS6 DA03','Selisih SS6 DA03','Status','Input'];
  var baris=fmRowsTampil().map(function(x){return [x.tanggal,x.ft,x.shift,x.rekapAwal,x.rekapAkhir,x.rekapQty,x.rekapDaily,x.ss6,x.selisihSs6,x.status,x.input_by||'']
    .map(function(v){return '"'+String(v==null?'':v).replace(/"/g,'""')+'"';}).join(';');});
  var blob=new Blob(['\ufeff'+kepala.join(';')+'\n'+baris.join('\n')],{type:'text/csv'});
  var a=document.createElement('a');a.href=URL.createObjectURL(blob);
  a.download='monitoring-presisi-flowmeter-'+FMFT.dari+'-'+FMFT.sampai+'.csv';a.click();URL.revokeObjectURL(a.href);
}

function fmKompres(file,cb){
  var img=new Image(),url=URL.createObjectURL(file);
  img.onload=function(){var s=Math.min(1,1280/Math.max(img.width,img.height));
    var c=document.createElement('canvas');c.width=Math.round(img.width*s);c.height=Math.round(img.height*s);
    c.getContext('2d').drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(url);
    cb(c.toDataURL('image/jpeg',0.72));};
  img.onerror=function(){fail(new Error('Foto tidak bisa dibaca'));};img.src=url;
}
function fmKotakFoto(id,judul,ada){
  return '<div class="field" style="margin:0;min-width:0"><label>'+judul+'</label>'+
  '<div id="'+id+'Box" style="border:1.5px dashed #94a3b8;border-radius:12px;padding:10px;text-align:center;min-height:150px;display:flex;flex-direction:column;gap:8px;align-items:center;justify-content:center;background:#f8fafc">'+
  '<img id="'+id+'Prev" alt="Preview '+judul+'" style="display:none;width:100%;height:110px;object-fit:cover;border-radius:9px">'+
  '<div id="'+id+'Nama" style="font-size:12px;color:#64748b;word-break:break-all;max-width:100%">'+(ada?'Foto tersimpan':'Belum ada foto')+'</div>'+
  '<label class="btn" for="'+id+'" style="cursor:pointer;margin:0"><span id="'+id+'Btn">'+(ada?'Ganti':'Upload foto')+'</span></label>'+
  '<input id="'+id+'" type="file" accept="image/*" style="display:none"></div></div>';
}
function fmModal(x,edit){
  var foto={akhir:'',sounding_depan:'',sounding_belakang:''};
  var adaFlow=x.rekapAwal!=null&&x.rekapAkhir!=null;
  var qty=adaFlow?(x.rekapQty!=null?Number(x.rekapQty):Number(x.rekapAkhir)-Number(x.rekapAwal)-(Number(x.pengurang)||0)):null;
  var selisih=qty==null?null:qty-Number(x.ss6||0);
  var status=qty==null?(edit?'Sudah Input':'Belum Input'):(Math.abs(selisih)<0.5?'Cocok':'Selisih');
  modal((edit?'Edit':'Input')+' Monitoring Presisi Flowmeter',
    '<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px">'+
    '<div class="field"><label>FT (terkunci)</label><input value="'+esc(x.ft)+'" disabled></div>'+
    '<div class="field"><label>Tanggal (terkunci)</label><input type="date" value="'+esc(x.tanggal)+'" disabled></div>'+
    '<div class="field"><label>Shift (terkunci)</label><input value="'+x.shift+'" disabled></div></div>'+
    '<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px">'+
    '<div class="field"><label>Flow Awal (otomatis Rekap Fuel Transaksi, terkunci)</label><input id="fmFlowAwal" value="'+fmN(x.rekapAwal)+'" disabled></div>'+
    '<div class="field"><label>Flow Akhir (otomatis Rekap Fuel Transaksi, terkunci)</label><input id="fmFlowAkhir" value="'+fmN(x.rekapAkhir)+'" disabled></div>'+
    '<div class="field"><label>Qty Flow (otomatis)</label><input id="fmQty" value="'+(qty==null?'-':fmN(qty)+' L')+'" disabled></div></div>'+
    '<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:10px 0">'+
    fmKotakFoto('fmFotoAkhir','Flowmeter Akhir',!!edit)+
    fmKotakFoto('fmFotoSD','Sounding Depan',!!(edit&&x.sounding_depan))+
    fmKotakFoto('fmFotoSB','Sounding Belakang',!!(edit&&x.sounding_belakang))+'</div>'+
    '<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px">'+
    '<div class="field"><label>SS6 DA03 (terkunci)</label><input value="'+fmN(x.ss6)+' L" disabled></div>'+
    '<div class="field"><label>Selisih SS6 DA03</label><input value="'+(selisih==null?'-':fmN(selisih)+' L')+'" disabled></div>'+
    '<div class="field"><label>Status</label><input value="'+esc(status)+'" disabled></div></div>',
    '<button type="button" class="btn ghost" data-close>Batal</button><button type="button" class="btn acc" id="fmSimpan">Simpan</button>');
  var pasang=function(id,kunci){
    $('#'+id).onchange=function(){var f=this.files[0];if(!f)return;
      fmKompres(f,function(d){foto[kunci]=d;var i=$('#'+id+'Prev');i.src=d;i.style.display='block';
        $('#'+id+'Nama').textContent=f.name;$('#'+id+'Btn').textContent='Ganti';});};
  };
  pasang('fmFotoAkhir','akhir');pasang('fmFotoSD','sounding_depan');pasang('fmFotoSB','sounding_belakang');
  if(edit){
    [['fmFotoAkhir','akhir',true],['fmFotoSD','sounding-depan',x.sounding_depan],['fmFotoSB','sounding-belakang',x.sounding_belakang]].forEach(function(a){
      if(!a[2])return;
      fetch('/api/flowmeter-ft/foto/'+x.id+'/'+a[1],{headers:{Authorization:'Bearer '+S.token}})
        .then(function(r){if(!r.ok)throw new Error('Foto tidak bisa dibuka');return r.blob();})
        .then(function(bl){var i=$('#'+a[0]+'Prev');if(i){i.src=URL.createObjectURL(bl);i.style.display='block';}})
        .catch(function(){});
    });
  }
  $('#fmSimpan').onclick=function(){
    if(!adaFlow)return fail(new Error('Flow Awal/Akhir Rekap Fuel Transaksi belum ada.'));
    if(qty<0)return fail(new Error('Flow Akhir Rekap Fuel Transaksi lebih kecil dari Flow Awal.'));
    if(!edit&&(!foto.akhir||!foto.sounding_depan||!foto.sounding_belakang))
      return fail(new Error('Upload 3 foto wajib: Flowmeter Akhir, Sounding Depan, Sounding Belakang'));
    var btn=this;btn.disabled=true;btn.textContent='Menyimpan…';
    var url=edit?'/api/flowmeter-ft/edit/'+x.id:'/api/flowmeter-ft/input-web';
    var body=edit?{foto_akhir:foto.akhir||undefined,foto_sounding_depan:foto.sounding_depan||undefined,foto_sounding_belakang:foto.sounding_belakang||undefined}
      :{ft:x.ft,tanggal:x.tanggal,shift:x.shift,foto_akhir:foto.akhir,foto_sounding_depan:foto.sounding_depan,foto_sounding_belakang:foto.sounding_belakang};
    fetch(url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+S.token},body:JSON.stringify(body)})
      .then(function(r){return r.json().catch(function(){return{};}).then(function(j){if(!r.ok)throw new Error(j.error||('HTTP '+r.status));return j;});})
      .then(function(R){closeModal();toast((edit?'Tersimpan. ':'Sudah Input. ')+'Qty '+fmN(R.qty)+' L · Status '+R.status);fmAmbil();})
      .catch(function(e){btn.disabled=false;btn.textContent='Simpan';fail(e);});
  };
}
function fmEdit(x){fmModal(x,true);}
function fmInput(x){fmModal(x,false);}
