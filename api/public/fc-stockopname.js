/* Berita Acara Stock Opname Start-End.
   Stock Awal = saldo administrasi sebelum Start, Total IN/OUT = terima/keluar
   ledger FuelCenter Start-End, Administrasi = Awal+IN-OUT,
   Qty Actual Sounding = sounding slot terakhir End, Deviasi = Actual-Administrasi.
   Menu Monthly Stock Opname existing tetap terpisah. */
var SO={dari:'',sampai:'',data:null,q:'',show:25,page:1};
function soDef(){
  var now=new Date(Date.now()+8*3600e3), sampai=now.toISOString().slice(0,10);
  var d=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1));
  return [d.toISOString().slice(0,10),sampai];
}
function pgBaStockOpname(){
  if(!SO.dari){ var r=soDef(); SO.dari=r[0]; SO.sampai=r[1]; }
  baWordingLoad();
  $('#page').innerHTML=pageH('Berita Acara Stock Opname','Berita Acara · stock awal, IN, OUT, administrasi, actual sounding, deviasi',
      baSelHtml()+'<span class="rng"><input type="date" id="soDari" value="'+SO.dari+'" aria-label="Start"><span>s/d</span><input type="date" id="soSampai" value="'+SO.sampai+'" aria-label="End"></span>'+
      baWordingBtn('stock-opname')+
      '<button type="button" class="btn acc" id="soExport">Export Excel</button>'+
      '<button type="button" class="btn" id="soPrint">Cetak BA</button>'+
      '<button type="button" class="btn-add" id="soBuat"><i>'+BAU_IC.save+'</i>Buat BA</button>')+
    '<div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap;align-items:center">'+
      '<input id="soQ" placeholder="cari nama FT / tangki" value="'+esc(SO.q)+'" style="min-width:240px">'+
      '<label>Show <select id="soShow">'+[10,25,50,100,150,0].map(function(n){
        return '<option value="'+n+'"'+(SO.show===n?' selected':'')+'>'+(n||'All')+'</option>'; }).join('')+'</select> entries</label>'+
      '<span style="flex:1"></span><span id="soInfo" style="color:#64748b;font-size:12px"></span></div>'+
    '<div id="soIsi"><div class="empty">Memuat…</div></div>'+
    '<div class="card"><h3><span>BA tersimpan · Berita Acara Stock Opname</span></h3><div class="tbl-wrap" id="soDocs"><div class="empty">Memuat…</div></div></div>';
  baSelBind();
  var ch=function(){ var a=$('#soDari').value,b=$('#soSampai').value||a; if(!a) return; if(b<a)b=a;
    SO.dari=a; SO.sampai=b; SO.data=null; SO.page=1; pgBaStockOpname(); };
  $('#soDari').onchange=ch; $('#soSampai').onchange=ch;
  var t; $('#soQ').oninput=function(){ SO.q=this.value; SO.page=1; clearTimeout(t); t=setTimeout(soGambar,200); };
  $('#soShow').onchange=function(){ SO.show=+this.value; SO.page=1; soGambar(); };
  $('#soExport').onclick=soExport; $('#soPrint').onclick=soPrint; $('#soBuat').onclick=soBuat;
  bauDocList('BERITA ACARA STOCK OPNAME','#soDocs');
  if(SO.data&&SO.data.dari===SO.dari&&SO.data.sampai===SO.sampai) soGambar(); else soAmbil();
}
function soAmbil(){
  run('apiBaStockOpname',S.token,{dari:SO.dari,sampai:SO.sampai}).then(function(R){
    if(S.page!=='tp-stock-opname') return; SO.data=R; soGambar();
  }).catch(function(e){ fail(e); if($('#soIsi')) $('#soIsi').innerHTML='<div class="empty">'+esc(e.message)+'</div>'; });
}
function soRows(){
  var q=SO.q.trim().toLowerCase();
  return ((SO.data&&SO.data.rows)||[]).filter(function(x){ return !q||String(x.kode).toLowerCase().indexOf(q)>=0; });
}
function soGambar(){
  var R=SO.data; if(!R||!$('#soIsi')) return;
  var rows=soRows(), total=R.total||{};
  var pages=SO.show?Math.max(1,Math.ceil(rows.length/SO.show)):1;
  if(SO.page>pages) SO.page=pages;
  var a=SO.show?(SO.page-1)*SO.show:0, tampil=SO.show?rows.slice(a,a+SO.show):rows;
  if($('#soInfo')) $('#soInfo').textContent='Showing '+(rows.length?a+1:0)+' to '+(a+tampil.length)+' of '+rows.length+' entries';
  $('#soIsi').innerHTML='<div class="card tc"><h3><span>Stock Opname '+fdate(R.dari)+' – '+fdate(R.sampai)+'</span></h3>'+
    '<div class="tbl-wrap"><table class="dense"><thead><tr><th>No</th><th>Nama FT</th><th>Stock Awal</th><th>Total IN</th><th>Total OUT</th><th>Administrasi</th><th>Qty Actual Sounding</th><th>Deviasi</th></tr></thead><tbody>'+
    (tampil.length?tampil.map(function(x,i){ return '<tr><td class="c">'+(a+i+1)+'</td><td><b>'+esc(x.kode)+'</b></td><td class="r num">'+n0(x.awal)+'</td><td class="r num">'+n0(x.totalIn)+'</td><td class="r num">'+n0(x.totalOut)+'</td><td class="r num"><b>'+n0(x.administrasi)+'</b></td><td class="r num">'+(x.actual===null?'-':n0(x.actual))+'</td><td class="r num">'+(x.deviasi===null?'-':n0(x.deviasi))+'</td></tr>'; }).join('')
      :'<tr><td colspan="8" class="empty">Tidak ada data stock opname pada periode ini</td></tr>')+
    '</tbody><tfoot><tr><td colspan="2"><b>TOTAL</b></td><td class="r num"><b>'+n0(total.awal)+'</b></td><td class="r num"><b>'+n0(total.totalIn)+'</b></td><td class="r num"><b>'+n0(total.totalOut)+'</b></td><td class="r num"><b>'+n0(total.administrasi)+'</b></td><td class="r num"><b>'+(total.adaActual?n0(total.actual):'-')+'</b></td><td class="r num"><b>'+(total.deviasi===null||total.deviasi===undefined?'-':n0(total.deviasi))+'</b></td></tr></tfoot></table></div>'+
    '<div style="display:flex;gap:8px;align-items:center;margin-top:10px"><button type="button" class="btn ghost sm" id="soPrev"'+(SO.page<=1?' disabled':'')+'>Previous</button><span>Page '+SO.page+' / '+pages+'</span><button type="button" class="btn ghost sm" id="soNext"'+(SO.page>=pages?' disabled':'')+'>Next</button></div>'+
    '<div style="font-size:12px;color:#64748b;margin-top:8px">Stock Awal = saldo administrasi sebelum Start. Total IN/OUT dari ledger FuelCenter selama Start–End. Administrasi = Stock Awal + Total IN − Total OUT. Qty Actual Sounding dari sounding slot terakhir End; kosong berarti sounding belum masuk, tidak ditebak. Deviasi = Actual − Administrasi.</div></div>';
  var pv=$('#soPrev'), nx=$('#soNext');
  if(pv) pv.onclick=function(){ if(SO.page>1){ SO.page--; soGambar(); } };
  if(nx) nx.onclick=function(){ if(SO.page<pages){ SO.page++; soGambar(); } };
}
function soSheet(){
  var R=SO.data, rows=soRows(), t=R.total||{};
  var aoa=[['BERITA ACARA STOCK OPNAME'],['Periode '+R.dari+' s/d '+R.sampai],
    ['No','Nama FT','Stock Awal','Total IN','Total OUT','Administrasi','Qty Actual Sounding','Deviasi']];
  rows.forEach(function(x,i){ aoa.push([i+1,x.kode,x.awal,x.totalIn,x.totalOut,x.administrasi,x.actual===null?'':x.actual,x.deviasi===null?'':x.deviasi]); });
  aoa.push(['','TOTAL',t.awal,t.totalIn,t.totalOut,t.administrasi,t.adaActual?t.actual:'',t.deviasi===null?'':t.deviasi]);
  return {name:'STOCK OPNAME',aoa:aoa,cols:[6,20,16,16,16,18,22,16],opts:{totalCol:1,ctr:[0],dec:[]}};
}
function soExport(){ if(!SO.data){ toast('Data belum termuat'); return; }
  fcXlsxDownload([soSheet()],'BA_STOCK_OPNAME_'+SO.dari+'_'+SO.sampai+'.xlsx'); toast('Export Excel diunduh'); }
function soDoc(){
  var R=SO.data, rows=soRows(), t=R.total||{}, now=new Date();
  var doc={key:'BERITA ACARA STOCK OPNAME',mode:'TABLE',from:R.dari,to:R.sampai,
    judul:'BERITA ACARA STOCK OPNAME',perihal:'STOCK OPNAME FUEL · '+baKey(R.dari,'-')+' – '+baKey(R.sampai,'-'),tempat:'PPA SITE BIB',
    intro:'Pada hari '+BA_HARI[now.getDay()]+', '+baTgl(now)+' telah dilaksanakan Stock Opname biosolar maintank dan fuel truck periode tanggal '+baKey(R.dari,'-')+' sampai tanggal '+baKey(R.sampai,'-')+', dengan rincian sebagai berikut :',
    penutup:'Demikian Berita Acara ini dibuat untuk dapat dipergunakan sebagaimana mestinya.',kota:'Tanah Bumbu',tgl:now.toISOString().slice(0,10),
    sg:lsGet('baSig')||[[S.user.name,'Admin Fuel'],['Ahmad Zaenal Muntaha','Group Leader Fuel'],['Bayu Setiawan','Act. Sect. Head SCM-Fuel']],
    table:{mode:'TABLE',nred:0,
      cols:[{h:'No',a:'c'},{h:'Nama FT'},{h:'Stock Awal',a:'r'},{h:'Total IN',a:'r'},{h:'Total OUT',a:'r'},{h:'Administrasi',a:'r'},{h:'Qty Actual Sounding',a:'r'},{h:'Deviasi',a:'r'}],
      rows:rows.map(function(x,i){ return {c:[String(i+1),x.kode,n0(x.awal),n0(x.totalIn),n0(x.totalOut),n0(x.administrasi),x.actual===null?'-':n0(x.actual),x.deviasi===null?'-':n0(x.deviasi)]}; }),
      foot:['','TOTAL',n0(t.awal),n0(t.totalIn),n0(t.totalOut),n0(t.administrasi),t.adaActual?n0(t.actual):'-',t.deviasi===null||t.deviasi===undefined?'-':n0(t.deviasi)]}};
  return baWordingApplyDoc('stock-opname',doc);
}
function soBuat(){
  if(!SO.data){ toast('Data belum termuat, tunggu sebentar'); return; }
  baWordingLoad().then(function(){ return bauGl(); }).then(function(gl){
    var doc=soDoc(), sg=doc.sg;
    modal('BUAT BERITA ACARA','<div class="tf"><div class="tk-info"><span>Berita Acara Stock Opname</span><span>'+fdate(SO.dari)+' – '+fdate(SO.sampai)+'</span></div>'+
      '<div class="tf-sec"><div class="tf-lb">Penandatangan</div>'+bauSigH(sg,gl)+'</div><div class="hint">Nomor BA otomatis. Isi BA tidak ikut berubah bila data berubah; ubah lewat Edit di BA tersimpan.</div></div>',
      '<button class="btn ghost" data-close>Batal</button><span class="sp"></span><button class="btn" id="soGo">Buat BA</button>');
    $('#modalRoot .modal').classList.add('m-sm');
    $('#soGo').onclick=function(){ var b=this, sgn=bauSigRead(); if(sgn.some(function(x){return !x[0];})){ toast('Nama penandatangan wajib diisi'); return; } lsSet('baSig',sgn); b.disabled=true;
      doc.sg=sgn;
      run('apiBaDocSave',S.token,doc,null).then(function(d){ toast('BA '+d.nomor+' tersimpan');
        modal('BA TERSIMPAN','<div class="tf"><div class="bau-done"><small>Nomor</small><b>'+esc(d.nomor)+'</b><span>Berita Acara Stock Opname · '+fdate(d.from)+' – '+fdate(d.to)+'</span></div></div>',
          '<button class="btn ghost" data-close>Tutup</button><span class="sp"></span><button class="btn" id="soP">🖨 Print sekarang</button>');
        $('#modalRoot .modal').classList.add('m-sm'); $('#soP').onclick=function(){ closeModal(); bauPrint(d); };
        rcClear(); bauDocList('BERITA ACARA STOCK OPNAME','#soDocs'); }).catch(function(e){ b.disabled=false; fail(e); }); };
  });
}
function soPrint(){ if(!SO.data){ toast('Data belum termuat'); return; }
  baWordingLoad().then(function(){ var doc=soDoc(); doc.id='stock-opname-'+SO.dari+'-'+SO.sampai; doc.nomor='(belum disimpan)'; bauPrint(doc); }); }
