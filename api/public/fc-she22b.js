/* SHE 22B Berita Acara (template Okt/Nov 2026 dari nanas):
   1) Rekap Qty: total qty Penambangan/Penunjang/Fasilitas, penerimaan PO +
      Non PO, total qty refuelling per vendor.
   2) Unit Take Out: unit dikeluarkan dari perhitungan + alasan.
   3) Unit Dihitung: unit masuk perhitungan (sheet LIST template).
   Data acuan klasifikasi/vendor/take-out dari template November; qty live
   SS6 DA03, PO dari GR SAP FS11-FS15, Non PO dari SAP movement 202. */
var SHE={bulan:'',data:null,q:'',show:50,mode:'rekap'};
var SHE_JUDUL={rekap:'SHE 22B Rekap Qty',takeout:'SHE 22B Unit Take Out',dihitung:'SHE 22B Unit Dihitung'};
function sheBulanLalu(){ var d=new Date(Date.now()+8*3600e3); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth()-1);
  return d.toISOString().slice(0,7); }
function pgShe22b(mode){
  baWordingLoad();
  SHE.mode=mode||'rekap';
  if(!SHE.bulan) SHE.bulan=sheBulanLalu();
  $('#page').innerHTML=pageH(SHE_JUDUL[SHE.mode],'Berita Acara · SHE 22B · acuan template November 2026',
      baSelHtml()+baWordingBtn('she-'+SHE.mode)+'<span class="rng"><input type="month" id="sheBulan" value="'+SHE.bulan+'"></span>'+
      '<button type="button" class="btn" id="shePrint">Cetak BA</button>'+
      '<button type="button" class="btn acc" id="sheExport">Export Excel</button>')+
    '<div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap;align-items:center">'+
    [['rekap','1 · Rekap Qty'],['takeout','2 · Unit Take Out'],['dihitung','3 · Unit Dihitung']].map(function(x){
      return '<button type="button" class="btn'+(SHE.mode===x[0]?' acc':'')+'" data-shemode="'+x[0]+'">'+x[1]+'</button>'; }).join('')+
    '<span style="flex:1"></span><input id="sheQ" placeholder="cari unit / vendor / klasifikasi / alasan" value="'+esc(SHE.q)+'" style="min-width:240px">'+
    '<label>Show <select id="sheShow">'+[10,25,50,100,150,0].map(function(n){
      return '<option value="'+n+'"'+(SHE.show===n?' selected':'')+'>'+(n||'All')+'</option>'; }).join('')+'</select> entries</label></div>'+
    '<div id="sheIsi"><div class="empty">Memuat…</div></div>';
  baSelBind();
  $('#sheBulan').onchange=function(){ if(this.value){ SHE.bulan=this.value; SHE.data=null; pgShe22b(SHE.mode); } };
  document.querySelectorAll('[data-shemode]').forEach(function(b){ b.onclick=function(){
    var p={rekap:'tp-she22b-rekap',takeout:'tp-she22b-takeout',dihitung:'tp-she22b-dihitung'}[b.dataset.shemode];
    goPage(p); }; });
  var t; $('#sheQ').oninput=function(){ SHE.q=this.value; clearTimeout(t); t=setTimeout(sheGambar,200); };
  $('#sheShow').onchange=function(){ SHE.show=+this.value; sheGambar(); };
  $('#sheExport').onclick=sheExport;
  $('#shePrint').onclick=shePrint;
  if(SHE.data&&SHE.data.bulan===SHE.bulan) sheGambar(); else sheAmbil();
}
function sheAmbil(){
  run('apiBaShe22b',S.token,{bulan:SHE.bulan}).then(function(R){
    if(S.page.indexOf('tp-she22b')!==0) return; SHE.data=R; sheGambar();
  }).catch(function(e){ fail(e); if($('#sheIsi')) $('#sheIsi').innerHTML='<div class="empty">'+esc(e.message)+'</div>'; });
}
function sheKartu(label,nilai,sub){
  return '<div class="card" style="padding:16px;flex:1;min-width:180px">'+
    '<div style="color:#64748b;font-weight:800;letter-spacing:.08em;text-transform:uppercase;font-size:12px">'+esc(label)+'</div>'+
    '<div style="font-size:26px;font-weight:800;color:#13235b;line-height:1.15;margin:4px 0">'+nilai+'</div>'+
    '<div style="font-size:12px;color:#64748b">'+sub+'</div></div>';
}
function sheSaring(rows,fields){
  var q=SHE.q.trim().toLowerCase(); if(!q) return rows;
  return rows.filter(function(x){ return fields.some(function(f){
    return String(x[f]||'').toLowerCase().indexOf(q)>=0; }); });
}
function sheLimit(rows){ return SHE.show?rows.slice(0,SHE.show):rows; }
function sheClosingHtml(R){
  var C=R.closing;
  if(!C||!C.tersedia) return '<div class="card tc" style="margin-bottom:12px"><h3><span>Rekonsiliasi Closing Stock · '+esc(R.bulan)+'</span></h3>'+
    '<p style="color:#b45309;font-size:13px">'+esc((C&&C.alasan)||'Closing Stock belum tersedia.')+'</p></div>';
  var tanda=function(n){ return (n>0?'+':n<0?'−':'')+n0(Math.abs(n))+' L'; };
  var baris=function(label,nilai,tebal,sub){
    return '<tr'+(tebal?' style="background:#eef2ff"':'')+'><td>'+(tebal?'<b>'+esc(label)+'</b>':esc(label))+
      (sub?'<div style="font-size:11px;color:#64748b">'+esc(sub)+'</div>':'')+
      '</td><td class="r num">'+(tebal?'<b>'+nilai+'</b>':nilai)+'</td></tr>'; };
  var rows='';
  rows+=baris('Stock Awal ADM',n0(C.awalAdm)+' L',1,'Closing awal bulan');
  rows+=baris('Penerimaan PO',tanda(C.penerimaanPo),0,'GR SAP FS11–FS15');
  rows+=baris('Penerimaan Non PO',tanda(C.penerimaanNonPo),0,'SAP movement 202');
  rows+=baris('Total Refuelling SS6',tanda(-C.totalSs6),0,'Dihitung + take out + belum terklasifikasi');
  rows+=baris('Selisih Penerimaan Closing',tanda(C.selisihPenerimaan),0,'Flow vendor closing '+n0(C.masukVendor)+' L − PO − Non PO');
  rows+=baris('BA / Koreksi Stok Closing',tanda(C.ba),0,'Koreksi stok di luar masuk vendor dan keluar flowmeter');
  rows+=baris('Selisih Keluar Flowmeter vs SS6',tanda(-C.selisihKeluarFlow),0,'Keluar flowmeter closing '+n0(C.keluarFlow)+' L − SS6');
  if(C.koreksiPembulatanAdm) rows+=baris('Koreksi Pembulatan',tanda(C.koreksiPembulatanAdm),0,'Pembulatan liter closing');
  rows+=baris('Stock Akhir ADM',n0(C.akhirAdm)+' L',1,C.cocokAdm?'Sama dengan Closing Stock':'Tidak sama dengan Closing Stock');
  if(C.awalAktual!=null&&C.akhirAktual!=null){
    rows+=baris('Stock Awal Aktual',n0(C.awalAktual)+' L',1,C.sumberAktualAwal==='template'?'Aktual awal dari template closing':'Sounding akhir bulan sebelumnya');
    rows+=baris('Gerakan Periode',tanda(C.gerakan),0,'PO + Non PO − SS6 + selisih penerimaan + BA − selisih flowmeter');
    if(C.deviasi!=null) rows+=baris('Selisih Pengukuran',tanda(C.deviasi),0,'Aktual terhadap gerakan closing');
    if(C.koreksiPembulatanAktual) rows+=baris('Koreksi Pembulatan Aktual',tanda(C.koreksiPembulatanAktual),0,'Pembulatan liter closing');
    rows+=baris('Stock Akhir Aktual',n0(C.akhirAktual)+' L',1,C.cocokAktual?'Sama dengan Closing Stock':'Tidak sama dengan Closing Stock');
  }
  return '<div class="card tc" style="margin-bottom:12px"><h3><span>Rekonsiliasi Closing Stock · '+esc(R.bulan)+
    ' · sampai '+esc(C.sampaiTanggal)+' shift '+C.sampaiShift+(C.lengkap?'':' · closing belum lengkap')+'</span></h3>'+
    '<div class="tbl-wrap"><table class="dense"><thead><tr><th>Uraian</th><th>Liter</th></tr></thead><tbody>'+rows+'</tbody></table></div></div>';
}

function sheGambar(){
  var R=SHE.data; if(!R||!$('#sheIsi')) return;
  if(SHE.mode==='rekap') return sheGambarRekap(R);
  if(SHE.mode==='takeout') return sheGambarTakeout(R);
  return sheGambarDihitung(R);
}
function sheGambarRekap(R){
  var klas=R.perKlasifikasi.map(function(k){
    return sheKartu(k.klasifikasi,n0(k.qty)+' L',n0(k.unitAktif)+' dari '+n0(k.unit)+' unit ada pengisian · '+n0(k.trx)+' transaksi'); }).join('');
  var belum=R.belum.length?sheKartu('Belum terklasifikasi',n0(R.totalBelum)+' L',
    R.belum.length+' unit SS6 belum ada di LIST/TAKEOUT template'):'';
  var ven=sheSaring(R.perVendor,['vendor']);
  $('#sheIsi').innerHTML=
    '<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:12px">'+klas+belum+'</div>'+
    '<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:12px">'+
      sheKartu('Penerimaan PO',n0(R.penerimaanPo.qty)+' L','GR SAP FS11–FS15 · '+n0(R.penerimaanPo.trx)+' dokumen')+
      sheKartu('Penerimaan Non PO',n0(R.penerimaanNonPo.qty)+' L','SAP movement 202 pengembalian · '+n0(R.penerimaanNonPo.trx)+' dokumen')+
      sheKartu('Total Penerimaan',n0(R.penerimaanPo.qty+R.penerimaanNonPo.qty)+' L','PO + Non PO')+
      sheKartu('Total Refuelling Dihitung',n0(R.totalDihitung)+' L','tanpa take out · SS6 total '+n0(R.totalSs6)+' L · take out '+n0(R.totalTakeout)+' L')+
    '</div>'+
    sheClosingHtml(R)+
    '<div class="card tc"><h3><span>Total Qty Refuelling per Vendor · '+esc(R.bulan)+'</span></h3>'+
    '<div class="tbl-wrap"><table class="dense"><thead><tr><th>No</th><th>Vendor / Owner</th><th>Unit Dihitung</th><th>Unit Ada Pengisian</th><th>Transaksi</th><th>Total Qty (L)</th></tr></thead><tbody>'+
    (ven.length?ven.map(function(v,i){ return '<tr><td class="c">'+(i+1)+'</td><td><b>'+esc(v.vendor)+'</b></td><td class="r num">'+n0(v.unit)+'</td><td class="r num">'+n0(v.unitAktif)+'</td><td class="r num">'+n0(v.trx)+'</td><td class="r num"><b>'+n0(v.qty)+'</b></td></tr>'; }).join('')
      :'<tr><td colspan="6" class="empty">Tidak ada vendor cocok pencarian</td></tr>')+
    '</tbody><tfoot><tr><td colspan="5"><b>TOTAL</b></td><td class="r num"><b>'+n0(ven.reduce(function(a,v){return a+v.qty;},0))+'</b></td></tr></tfoot></table></div>'+
    (R.belum.length?'<p style="color:#b45309;font-size:12px">Unit belum terklasifikasi (belum masuk Penambangan/Penunjang/Fasilitas): '+
      R.belum.slice(0,20).map(function(u){ return esc(u.unit)+' '+n0(u.qty)+' L'; }).join(' · ')+
      (R.belum.length>20?' · …':'')+'</p>':'')+
    '</div>';
}
function sheGambarTakeout(R){
  var rows=sheSaring(R.takeout,['unit','owner','alasan','catatan']);
  var tampil=sheLimit(rows);
  $('#sheIsi').innerHTML=
    '<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:12px">'+
      sheKartu('Unit Take Out',n0(R.takeout.length)+' unit','dikeluarkan dari perhitungan SHE 22B')+
      sheKartu('Qty Take Out',n0(R.totalTakeout)+' L','refuelling SS6 unit take out bulan ini')+
      sheKartu('Ada Pengisian',n0(R.takeout.filter(function(u){return u.qty;}).length)+' unit','unit take out yang tetap terisi bulan ini')+
    '</div>'+
    '<div class="card tc"><h3><span>Unit Take Out · '+esc(R.bulan)+' · Showing '+tampil.length+' of '+rows.length+' entries</span></h3>'+
    '<div class="tbl-wrap"><table class="dense"><thead><tr><th>No</th><th>Unit</th><th>Owner</th><th>Alasan Dikeluarkan</th><th>Vol (L)</th><th>Jml Transaksi</th><th>Total HM/KM</th><th>Catatan</th></tr></thead><tbody>'+
    (tampil.length?tampil.map(function(u,i){ return '<tr><td class="c">'+(i+1)+'</td><td><b>'+esc(u.unit)+'</b></td><td>'+esc(u.owner)+'</td><td>'+esc(u.alasan)+'</td><td class="r num">'+n0(u.qty)+'</td><td class="r num">'+n0(u.trx)+'</td><td class="r num">'+(u.totalHmKm==null?'-':n0(u.totalHmKm))+'</td><td>'+esc(u.catatan||'-')+'</td></tr>'; }).join('')
      :'<tr><td colspan="8" class="empty">Tidak ada unit take out cocok pencarian</td></tr>')+
    '</tbody><tfoot><tr><td colspan="4"><b>TOTAL TAKE OUT</b></td><td class="r num"><b>'+n0(rows.reduce(function(a,u){return a+u.qty;},0))+'</b></td><td colspan="3"></td></tr></tfoot></table></div></div>';
}
function sheGambarDihitung(R){
  var rows=sheSaring(R.dihitung,['unit','type','vendor','klasifikasi']);
  var tampil=sheLimit(rows);
  $('#sheIsi').innerHTML=
    '<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:12px">'+
      sheKartu('Unit Dihitung',n0(R.dihitung.length)+' unit','masuk perhitungan SHE 22B (sheet LIST)')+
      sheKartu('Qty Dihitung',n0(R.totalDihitung)+' L','refuelling SS6 tanpa take out')+
      sheKartu('Ada Pengisian',n0(R.dihitung.filter(function(u){return u.qty;}).length)+' unit','unit dihitung yang terisi bulan ini')+
    '</div>'+
    '<div class="card tc"><h3><span>Unit Dihitung / Masuk Perhitungan · '+esc(R.bulan)+' · Showing '+tampil.length+' of '+rows.length+' entries</span></h3>'+
    '<div class="tbl-wrap"><table class="dense"><thead><tr><th>No</th><th>Unit</th><th>Type Category</th><th>Vendor / Owner</th><th>Klasifikasi</th><th>Qty (L)</th><th>Jml Transaksi</th><th>Total HM/KM</th></tr></thead><tbody>'+
    (tampil.length?tampil.map(function(u,i){ return '<tr><td class="c">'+(i+1)+'</td><td><b>'+esc(u.unit)+'</b></td><td>'+esc(u.type)+'</td><td>'+esc(u.vendor)+'</td><td>'+esc(u.klasifikasi)+'</td><td class="r num">'+n0(u.qty)+'</td><td class="r num">'+n0(u.trx)+'</td><td class="r num">'+(u.totalHmKm==null?'-':n0(u.totalHmKm))+'</td></tr>'; }).join('')
      :'<tr><td colspan="8" class="empty">Tidak ada unit cocok pencarian</td></tr>')+
    '</tbody><tfoot><tr><td colspan="5"><b>TOTAL DIHITUNG</b></td><td class="r num"><b>'+n0(rows.reduce(function(a,u){return a+u.qty;},0))+'</b></td><td colspan="2"></td></tr></tfoot></table></div></div>';
}
/* Cetak BA SHE 22B: template bauHtml yang sama (bp1, kolom rapat).
   Mengikuti pencarian di layar, semua baris terfilter dicetak (Show hanya tampilan). */
function shePrint(){
  var R=SHE.data; if(!R){ toast('Data SHE 22B belum dimuat'); return; }
  var now=new Date(), last=new Date(Date.UTC(+R.bulan.slice(0,4),+R.bulan.slice(5,7),0)).getUTCDate();
  var cols,rows,foot=null,intro;
  if(SHE.mode==='rekap'){
    cols=[{h:'No',a:'c'},{h:'Uraian'},{h:'Unit',a:'r'},{h:'Unit Ada Pengisian',a:'r'},{h:'Transaksi',a:'r'},{h:'Total Qty (Liter)',a:'r'}];
    rows=R.perKlasifikasi.map(function(k,i){ return {c:[String(i+1),k.klasifikasi,n0(k.unit),n0(k.unitAktif),n0(k.trx),n0(k.qty)]}; });
    rows.push({c:['','TOTAL DIHITUNG','','','',n0(R.totalDihitung)]});
    rows.push({c:['','TAKE OUT',n0(R.takeout.length),'','',n0(R.totalTakeout)]});
    rows.push({c:['','BELUM TERKLASIFIKASI',n0(R.belum.length),'','',n0(R.totalBelum)]});
    rows.push({c:['','TOTAL SS6','','','',n0(R.totalSs6)]});
    rows.push({c:['','PENERIMAAN PO (GR SAP FS11-FS15)','','',n0(R.penerimaanPo.trx),n0(R.penerimaanPo.qty)]});
    rows.push({c:['','PENERIMAAN NON PO (SAP 202)','','',n0(R.penerimaanNonPo.trx),n0(R.penerimaanNonPo.qty)]});
    if(R.closing&&R.closing.tersedia){
      rows.push({c:['','STOCK AWAL ADM (CLOSING)','','','',n0(R.closing.awalAdm)]});
      rows.push({c:['','STOCK AKHIR ADM (CLOSING)','','','',n0(R.closing.akhirAdm)]});
      if(R.closing.awalAktual!=null) rows.push({c:['','STOCK AWAL AKTUAL (CLOSING)','','','',n0(R.closing.awalAktual)]});
      if(R.closing.akhirAktual!=null) rows.push({c:['','STOCK AKHIR AKTUAL (CLOSING)','','','',n0(R.closing.akhirAktual)]});
    }
    intro='Pada hari '+BA_HARI[now.getDay()]+', '+baTgl(now)+' telah dilakukan rekapitulasi qty fuel SHE 22B bulan '+R.bulan+
      ' berdasarkan refuelling SS6 DA03, penerimaan PO dari GR SAP FS11 sampai FS15, dan penerimaan Non PO dari SAP movement 202, dengan rincian sebagai berikut :';
  } else if(SHE.mode==='takeout'){
    var tk=sheSaring(R.takeout,['unit','owner','alasan','catatan']);
    cols=[{h:'No',a:'c'},{h:'Unit'},{h:'Owner',a:'c'},{h:'Alasan Dikeluarkan'},{h:'Vol (Liter)',a:'r'},{h:'Transaksi',a:'r'},{h:'Total HM/KM',a:'r'}];
    rows=tk.map(function(u,i){ return {c:[String(i+1),u.unit,u.owner,u.alasan,n0(u.qty),n0(u.trx),u.totalHmKm==null?'-':n0(u.totalHmKm)]}; });
    foot=['','TOTAL TAKE OUT','','',n0(tk.reduce(function(a,u){return a+u.qty;},0)),'',''];
    intro='Pada hari '+BA_HARI[now.getDay()]+', '+baTgl(now)+' telah dilakukan pendataan unit take out SHE 22B bulan '+R.bulan+
      ' yang dikeluarkan dari perhitungan, dengan rincian sebagai berikut :';
  } else {
    var dh=sheSaring(R.dihitung,['unit','type','vendor','klasifikasi']);
    cols=[{h:'No',a:'c'},{h:'Unit'},{h:'Type Category'},{h:'Vendor / Owner',a:'c'},{h:'Klasifikasi',a:'c'},{h:'Qty (Liter)',a:'r'},{h:'Transaksi',a:'r'},{h:'Total HM/KM',a:'r'}];
    rows=dh.map(function(u,i){ return {c:[String(i+1),u.unit,u.type,u.vendor,u.klasifikasi,n0(u.qty),n0(u.trx),u.totalHmKm==null?'-':n0(u.totalHmKm)]}; });
    foot=['','TOTAL DIHITUNG','','','',n0(dh.reduce(function(a,u){return a+u.qty;},0)),'',''];
    intro='Pada hari '+BA_HARI[now.getDay()]+', '+baTgl(now)+' telah dilakukan pendataan unit dihitung SHE 22B bulan '+R.bulan+
      ' yang masuk perhitungan, dengan rincian sebagai berikut :';
  }
  var doc=baWordingApplyDoc('she-'+SHE.mode,{key:'SHE 22B · '+SHE_JUDUL[SHE.mode].toUpperCase(),mode:'TABLE',
    id:'she22b-'+SHE.mode+'-'+R.bulan,nomor:'(belum disimpan)',
    from:R.bulan+'-01',to:R.bulan+'-'+p2(last),
    judul:'BERITA ACARA '+SHE_JUDUL[SHE.mode].toUpperCase(),
    perihal:SHE_JUDUL[SHE.mode].toUpperCase()+' · '+R.bulan,tempat:'PPA SITE BIB',
    intro:intro,penutup:'Demikian Berita Acara ini dibuat untuk dapat dipergunakan sebagaimana mestinya.',
    kota:'Tanah Bumbu',tgl:now.toISOString().slice(0,10),
    sg:lsGet('baSig')||[[S.user.name,'Admin Fuel'],['Ahmad Zaenal Muntaha','Group Leader Fuel'],['Bayu Setiawan','Act. Sect. Head SCM-Fuel']],
    table:{mode:'TABLE',nred:0,cols:cols,rows:rows,foot:foot}},{bulan:R.bulan});
  doc.sg=baWordingSg('she-'+SHE.mode,doc.sg);
  bauPrint(doc);
}
function sheExport(){
  var R=SHE.data; if(!R){ toast('Data SHE 22B belum dimuat'); return; }
  var rekap=[['SHE 22B REKAP QTY',R.bulan],[],['Klasifikasi','Unit Dihitung','Unit Ada Pengisian','Transaksi','Total Qty (L)']]
    .concat(R.perKlasifikasi.map(function(k){ return [k.klasifikasi,k.unit,k.unitAktif,k.trx,k.qty]; }))
    .concat([['TOTAL DIHITUNG','','','',R.totalDihitung],['TAKE OUT',R.takeout.length,'','',R.totalTakeout],
      ['BELUM TERKLASIFIKASI',R.belum.length,'','',R.totalBelum],['TOTAL SS6','','','',R.totalSs6],[],
      ['Penerimaan PO (GR SAP FS11-FS15)',R.penerimaanPo.trx,'dokumen','',R.penerimaanPo.qty],
      ['Penerimaan Non PO (SAP 202)',R.penerimaanNonPo.trx,'dokumen','',R.penerimaanNonPo.qty],
      ['TOTAL PENERIMAAN','','','',R.penerimaanPo.qty+R.penerimaanNonPo.qty],[],
      ['REKONSILIASI CLOSING STOCK','','','',''],
      R.closing&&R.closing.tersedia?['Sampai closing',R.closing.sampaiTanggal,'shift',R.closing.sampaiShift,R.closing.lengkap?'lengkap':'belum lengkap']:['Closing Stock',(R.closing&&R.closing.alasan)||'belum tersedia','','',''],
      R.closing&&R.closing.tersedia?['Stock Awal ADM','','','',R.closing.awalAdm]:[],
      R.closing&&R.closing.tersedia?['Penerimaan PO (closing)','','','',R.closing.penerimaanPo]:[],
      R.closing&&R.closing.tersedia?['Penerimaan Non PO (closing)','','','',R.closing.penerimaanNonPo]:[],
      R.closing&&R.closing.tersedia?['Total Refuelling SS6 (closing)','','','',-R.closing.totalSs6]:[],
      R.closing&&R.closing.tersedia?['Selisih Penerimaan Closing','','','',R.closing.selisihPenerimaan]:[],
      R.closing&&R.closing.tersedia?['BA / Koreksi Stok Closing','','','',R.closing.ba]:[],
      R.closing&&R.closing.tersedia?['Selisih Keluar Flowmeter vs SS6','','','',-R.closing.selisihKeluarFlow]:[],
      R.closing&&R.closing.tersedia&&R.closing.koreksiPembulatanAdm?['Koreksi Pembulatan ADM','','','',R.closing.koreksiPembulatanAdm]:[],
      R.closing&&R.closing.tersedia?['Stock Akhir ADM','','','',R.closing.akhirAdm]:[],
      R.closing&&R.closing.tersedia?['Stock Awal Aktual','','','',R.closing.awalAktual]:[],
      R.closing&&R.closing.tersedia?['Gerakan Periode','','','',R.closing.gerakan]:[],
      R.closing&&R.closing.tersedia?['Selisih Pengukuran','','','',R.closing.deviasi]:[],
      R.closing&&R.closing.tersedia&&R.closing.koreksiPembulatanAktual?['Koreksi Pembulatan Aktual','','','',R.closing.koreksiPembulatanAktual]:[],
      R.closing&&R.closing.tersedia?['Stock Akhir Aktual','','','',R.closing.akhirAktual]:[],[],
      ['Vendor / Owner','Unit Dihitung','Unit Ada Pengisian','Transaksi','Total Qty Refuelling (L)']])
    .concat(R.perVendor.map(function(v){ return [v.vendor,v.unit,v.unitAktif,v.trx,v.qty]; }));
  var takeout=[['Unit','Owner','Alasan Dikeluarkan','Vol (L)','Jml Transaksi','HM/KM Min','HM/KM Max','Total HM/KM','Catatan']]
    .concat(R.takeout.map(function(u){ return [u.unit,u.owner,u.alasan,u.qty,u.trx,u.hmMin,u.hmMax,u.totalHmKm,u.catatan]; }));
  var dihitung=[['Unit','Type Category','Vendor / Owner','Klasifikasi','Qty (L)','Jml Transaksi','HM/KM Min','HM/KM Max','Total HM/KM']]
    .concat(R.dihitung.map(function(u){ return [u.unit,u.type,u.vendor,u.klasifikasi,u.qty,u.trx,u.hmMin,u.hmMax,u.totalHmKm]; }));
  var belum=[['Unit','Transaksi','Qty (L)']].concat(R.belum.map(function(u){ return [u.unit,u.trx,u.qty]; }));
  fcXlsxDownload([
    {name:'REKAP QTY',aoa:rekap,cols:[42,16,20,14,18]},{name:'UNIT TAKE OUT',aoa:takeout,cols:[24,16,22,14,14,14,14,14,50]},
    {name:'UNIT DIHITUNG',aoa:dihitung,cols:[24,24,24,16,14,14,14,14,14]},{name:'BELUM TERKLASIFIKASI',aoa:belum,cols:[24,14,14]}
  ],'SHE22B_'+R.bulan+'.xlsx');
}
