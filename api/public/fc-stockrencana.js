/* BA Monthly Stock Opname Fuel BIB (stock akhir, contoh BA SO: administrasi/SAP vs stock fisik,
   deviasi + persentase) dan BA Monthly Rencana/Realisasi Fuel (contoh Rencana
   dan Realisasi Fuel PT PPA: rencana, diterima, dipakai, biaya).
   Diterima = total solar diterima GR SAP FS11-FS15. Dipakai + biaya dari SAP
   posting date: qty dan Amount in LC. */
var SR={bulan:'',data:null};
function srBulanDef(){ var d=new Date(Date.now()+8*3600e3); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth()-1);
  return d.toISOString().slice(0,7); }
function srJudul(){ return S.page==='tp-8'?'Monthly Stock Opname Fuel BIB':'Monthly Rencana dan Realisasi Fuel'; }
/* kunci BA tersimpan tetap kunci lama supaya BA yang sudah dibuat tetap tampil */
function srKey(){ return (S.page==='tp-8'?'MONTHLY STOCK AKHIR FUEL BIB':'MONTHLY RENCANA FUEL')+' · '+SR.bulan; }
function srLabel(){ return srJudul().toUpperCase()+' · '+SR.bulan; }
function pgBaStockRencana(){
  baWordingLoad();
  if(!SR.bulan) SR.bulan=srBulanDef();
  var judul=srJudul();
  $('#page').innerHTML=pageH(judul,'Berita Acara · '+(S.page==='tp-8'
      ?'stock opname maintank & fuel truck akhir bulan':'rencana dan realisasi pemakaian solar'),
      baSelHtml()+baWordingBtn(S.page==='tp-8'?'stock-opname-monthly':'rencana')+'<span class="rng"><input type="month" id="srBulan" value="'+SR.bulan+'"></span>'+
      '<button type="button" class="btn acc" id="srExport">Export Report</button>'+
      '<button type="button" class="btn" id="srPrint">Cetak BA</button>'+
      '<button type="button" class="btn-add" id="srBuat"><i>'+BAU_IC.save+'</i>Buat BA</button>')+
    '<div id="srIsi"><div class="empty">Memuat…</div></div>'+
    '<div class="card"><h3><span>BA tersimpan · '+esc(srLabel())+'</span></h3><div class="tbl-wrap" id="srDocs"><div class="empty">Memuat…</div></div></div>';
  baSelBind();
  $('#srBulan').onchange=function(){ if(this.value){ SR.bulan=this.value; SR.data=null; pgBaStockRencana(); } };
  $('#srExport').onclick=srExport; $('#srPrint').onclick=srPrint; $('#srBuat').onclick=srBuat;
  bauDocList(srKey(),'#srDocs');
  if(SR.data&&SR.data.bulan===SR.bulan) srGambar(); else srAmbil();
}
function srAmbil(){
  run('apiBaStockRencana',S.token,{bulan:SR.bulan}).then(function(R){
    if(['tp-8','tp-11','tp-12'].indexOf(S.page)<0) return; SR.data=R; srGambar();
  }).catch(function(e){ fail(e); if($('#srIsi')) $('#srIsi').innerHTML='<div class="empty">'+esc(e.message)+'</div>'; });
}
function srRp(v){ return 'Rp'+n0(v); }
function srGambar(){
  var R=SR.data; if(!R||!$('#srIsi')) return;
  if(S.page==='tp-8'){
    var rows=R.stock||[], t=R.total||{};
    $('#srIsi').innerHTML='<div class="card tc"><h3><span>Stock akhir '+fdate(R.sampai)+' · administrasi/SAP vs stock fisik</span></h3>'+
      '<div class="tbl-wrap"><table class="dense"><thead><tr><th>No</th><th>Kode Tangki</th><th>Administrasi/SAP (Liter)</th><th>Stock Fisik (Liter)</th><th>Deviasi (Liter)</th><th>Persentase (%)</th></tr></thead><tbody>'+
      (rows.length?rows.map(function(x,i){ return '<tr><td class="c">'+(i+1)+'</td><td><b>'+esc(x.kode)+'</b></td><td class="r num">'+n0(x.admin)+'</td><td class="r num">'+(x.fisik===null?'-':n0(x.fisik))+'</td><td class="r num">'+(x.deviasi===null?'-':n0(x.deviasi))+'</td><td class="r num">'+(x.persen===null?'-':(x.persen*100).toFixed(2).replace('.',',')+'%')+'</td></tr>'; }).join('')
        :'<tr><td colspan="6" class="empty">Tidak ada stock akhir bulan ini</td></tr>')+
      '</tbody><tfoot><tr><td colspan="2"><b>TOTAL</b></td><td class="r num"><b>'+n0(t.admin)+'</b></td><td class="r num"><b>'+(t.adaFisik?n0(t.fisik):'-')+'</b></td><td class="r num"><b>'+(t.deviasi===null||t.deviasi===undefined?'-':n0(t.deviasi))+'</b></td><td></td></tr></tfoot></table></div>'+
      '<div style="font-size:12px;color:#64748b;margin-top:8px">Administrasi dari ledger FuelCenter akhir bulan shift 2. Stock fisik dari sounding akhir bulan. Deviasi = stock fisik − administrasi. Fisik kosong berarti sounding akhir bulan belum masuk, tidak ditebak.</div></div>';
    return;
  }
  var pct=R.rencana?((R.dipakai/R.rencana)*100).toFixed(2).replace('.',',')+'%':'-';
  $('#srIsi').innerHTML='<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:12px">'+
    [['Rencana Solar',R.rencana===null?'-':n0(R.rencana)+' L'],['Diterima',n0(R.diterima)+' L'],
     ['Dipakai',n0(R.dipakai)+' L'],['Biaya Dipakai',srRp(R.biaya)]].map(function(k){
      return '<div class="card" style="padding:16px;flex:1;min-width:180px"><div style="color:#64748b;font-weight:800;letter-spacing:.08em;text-transform:uppercase;font-size:12px">'+k[0]+'</div><div style="font-size:24px;font-weight:800;color:#13235b">'+k[1]+'</div></div>'; }).join('')+'</div>'+
    '<div class="card tc"><h3><span>Rencana dan realisasi solar '+esc(R.bulan)+'</span></h3>'+
    '<div class="tbl-wrap"><table class="dense"><thead><tr><th>Bulan</th><th>Rencana Solar (Liter)</th><th>Diterima (Liter)</th><th>Dipakai (Liter)</th><th>Biaya (Rp)</th><th>Realisasi vs Rencana</th><th>Supplier</th></tr></thead><tbody>'+
    '<tr><td class="c"><b>'+esc(R.bulan)+'</b></td><td class="r num">'+(R.rencana===null?'-':n0(R.rencana))+'</td><td class="r num"><b>'+n0(R.diterima)+'</b></td><td class="r num"><b>'+n0(R.dipakai)+'</b></td><td class="r num"><b>'+srRp(R.biaya)+'</b></td><td class="r num">'+pct+'</td><td>'+esc(R.supplier)+'</td></tr>'+
    '</tbody></table></div>'+
    '<div style="font-size:12px;color:#64748b;margin-top:8px">Diterima = total solar yang diterima, GR SAP maintank FS11–FS15 (movement 101+102 net, '+n0(R.grTrx)+' baris). Dipakai dan biaya dari data SAP posting date bulan ini: qty dipakai dan kolom Amount in LC ('+n0(R.sapTrx)+' baris). November 2026 diterima 17.155.894 L persis file contoh; dipakai SAP 17.406.980 L (file 17.396.547 L, ada pengurang manual 10.433 L); biaya SAP Rp341.241.561.004 (file Rp341.241.569.264, selisih Rp8.260).</div></div>';
}
function srSheet(){
  var R=SR.data;
  if(S.page==='tp-8'){
    var aoa=[['BERITA ACARA STOCK OPNAME MAIN TANK & FUEL TRUCK'],['PT PUTRA PERKASA ABADI - JOBSITE BIB · stock akhir '+R.sampai],
      ['No','Kode Tangki','Administrasi/SAP (Liter)','Stock Fisik (Liter)','Deviasi (Liter)','Persentase (%)']];
    (R.stock||[]).forEach(function(x,i){ aoa.push([i+1,x.kode,x.admin,x.fisik===null?'':x.fisik,x.deviasi===null?'':x.deviasi,x.persen===null?'':x.persen]); });
    aoa.push(['','TOTAL',R.total.admin,R.total.adaFisik?R.total.fisik:'',R.total.deviasi===null?'':R.total.deviasi,'']);
    return {name:'STOCK AKHIR BIB',aoa:aoa,cols:[6,18,22,20,18,16],opts:{totalCol:1,ctr:[0],dec:[]}};
  }
  return {name:'RENCANA FUEL',aoa:[['RENCANA DAN REALISASI PEMAKAIAN BBM PT PPA'],['Bulan '+R.bulan+' · supplier '+R.supplier],
    ['Bulan','Rencana Solar (Liter)','Diterima (Liter)','Dipakai (Liter)','Biaya (Rp)','Supplier'],
    [R.bulan,R.rencana===null?'':R.rencana,R.diterima,R.dipakai,R.biaya,R.supplier]],
    cols:[14,22,20,20,24,28],opts:{totalCol:0,ctr:[0],dec:[]}};
}
function srExport(){ if(!SR.data){ toast('Data belum termuat'); return; }
  fcXlsxDownload([srSheet()],srLabel().replace(/[^A-Z0-9]+/g,'_')+'.xlsx'); toast('Export report diunduh'); }
function srDoc(){
  var R=SR.data, now=new Date(), stock=S.page==='tp-8';
  var cols=stock?[{h:'No',a:'c'},{h:'Kode Tangki'},{h:'Administrasi/SAP (Liter)',a:'r'},{h:'Stock Fisik (Liter)',a:'r'},{h:'Deviasi (Liter)',a:'r'},{h:'Persentase (%)',a:'r'}]
    :[{h:'Bulan',a:'c'},{h:'Rencana Solar (Liter)',a:'r'},{h:'Diterima (Liter)',a:'r'},{h:'Dipakai (Liter)',a:'r'},{h:'Biaya (Rp)',a:'r'},{h:'Supplier'}];
  var rows=stock?(R.stock||[]).map(function(x,i){ return {c:[String(i+1),x.kode,n0(x.admin),x.fisik===null?'-':n0(x.fisik),x.deviasi===null?'-':n0(x.deviasi),x.persen===null?'-':(x.persen*100).toFixed(2).replace('.',',')+'%']}; })
    :[{c:[R.bulan,R.rencana===null?'-':n0(R.rencana),n0(R.diterima),n0(R.dipakai),srRp(R.biaya),R.supplier]}];
  var foot=stock?['','TOTAL',n0(R.total.admin),R.total.adaFisik?n0(R.total.fisik):'-',R.total.deviasi===null?'-':n0(R.total.deviasi),'']:null;
  return baWordingApplyDoc(stock?'stock-opname-monthly':'rencana',{key:srKey(),mode:'TABLE',from:R.dari,to:R.sampai,
    judul:stock?'BERITA ACARA STOCK OPNAME MAIN TANK & FUEL TRUCK':'BERITA ACARA MONTHLY RENCANA DAN REALISASI FUEL',
    perihal:srLabel(),tempat:'PPA SITE BIB',
    intro:stock?'Pada hari '+BA_HARI[now.getDay()]+', '+baTgl(now)+' telah dilaksanakan Stock Opname biosolar maintank FS10 sampai FS15 serta fuel truck untuk stock akhir tanggal '+baKey(R.sampai,'-')+', dengan rincian sebagai berikut :'
      :'Pada hari '+BA_HARI[now.getDay()]+', '+baTgl(now)+' telah dilakukan rekapitulasi rencana dan realisasi fuel bulan '+R.bulan+'. Total diterima adalah total solar yang diterima sebesar '+n0(R.diterima)+' liter, dipakai '+n0(R.dipakai)+' liter dengan biaya '+srRp(R.biaya)+' dari kolom Amount in LC data SAP, dengan rincian sebagai berikut :',
    penutup:'Demikian Berita Acara ini dibuat untuk dapat dipergunakan sebagaimana mestinya.',kota:'Tanah Bumbu',tgl:now.toISOString().slice(0,10),
    table:{mode:'TABLE',nred:0,cols:cols,rows:rows,foot:foot}},{bulan:R.bulan,diterima:n0(R.diterima),dipakai:n0(R.dipakai),biaya:srRp(R.biaya)});
}
function srBuat(){
  if(!SR.data){ toast('Data belum termuat, tunggu sebentar'); return; }
  bauGl().then(function(gl){
    var sg=baWordingSg(S.page==='tp-8'?'stock-opname-monthly':'rencana',lsGet('baSig')||[[S.user.name,'Admin Fuel'],['Ahmad Zaenal Muntaha','Group Leader Fuel'],['Bayu Setiawan','Act. Sect. Head SCM-Fuel']]);
    modal('BUAT BERITA ACARA','<div class="tf"><div class="tk-info"><span>'+esc(srLabel())+'</span><span>Portrait</span></div>'+
      '<div class="tf-sec"><div class="tf-lb">Penandatangan</div>'+bauSigH(sg,gl)+'</div><div class="hint">Nomor BA otomatis. Isi BA tidak ikut berubah bila data berubah; ubah lewat Edit di BA tersimpan.</div></div>',
      '<button class="btn ghost" data-close>Batal</button><span class="sp"></span><button class="btn" id="srGo">Buat BA</button>');
    $('#modalRoot .modal').classList.add('m-sm');
    $('#srGo').onclick=function(){ var b=this, sgn=bauSigRead(); if(sgn.some(function(x){return !x[0];})){ toast('Nama penandatangan wajib diisi'); return; } lsSet('baSig',sgn); b.disabled=true;
      var doc=srDoc(); doc.sg=sgn;
      run('apiBaDocSave',S.token,doc,null).then(function(d){ toast('BA '+d.nomor+' tersimpan');
        modal('BA TERSIMPAN','<div class="tf"><div class="bau-done"><small>Nomor</small><b>'+esc(d.nomor)+'</b><span>'+esc(srLabel())+'</span></div></div>',
          '<button class="btn ghost" data-close>Tutup</button><span class="sp"></span><button class="btn" id="srP">🖨 Print sekarang</button>');
        $('#modalRoot .modal').classList.add('m-sm'); $('#srP').onclick=function(){ closeModal(); bauPrint(d); };
        rcClear(); bauDocList(srKey(),'#srDocs'); }).catch(function(e){ b.disabled=false; fail(e); }); };
  });
}
function srPrint(){ if(!SR.data){ toast('Data belum termuat'); return; }
  var doc=srDoc(); doc.id='stock-rencana-'+S.page+'-'+SR.bulan; doc.nomor='(belum disimpan)';
  doc.sg=baWordingSg(S.page==='tp-8'?'stock-opname-monthly':'rencana',lsGet('baSig')||[[S.user.name,'Admin Fuel'],['Ahmad Zaenal Muntaha','Group Leader Fuel'],['Bayu Setiawan','Act. Sect. Head SCM-Fuel']]);
  bauPrint(doc); }
