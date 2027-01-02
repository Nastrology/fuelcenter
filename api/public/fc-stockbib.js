/* Monitoring Stock BIB: Card, Overview, Summary Transaction, Transaction. */
var SB={view:'stock',tab:'SEMUA',dari:'',sampai:'',q:'',data:null};
function sbN(v){ return v==null?'-':Number(v).toLocaleString('id-ID'); }
function sbTgl(k){ return k?k.slice(8)+'/'+k.slice(5,7)+'/'+k.slice(0,4):'-'; }
function sbLabel(k){ return k==='SEMUA'?'Total BIB':k==='GA'?'BIB':k==='ENVIRO'?'ENVIRO':k==='ASI'?'ASI':k; }
function sbStatus(s){ return s==='DEFISIT'?'Defisit':'Surplus'; }
function pgStockBib(){
  if(SB.view==='voucher') return pgVoucherBib();
  $('#page').innerHTML=pageH('Monitoring Stock BIB','','<span id="sbTools"></span>')+sbTabs()+
    '<div class="card" style="padding:12px;margin-bottom:12px"><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:end">'+
    '<div class="field" style="margin:0"><label>Start</label><input type="date" id="sbDari"></div>'+
    '<div class="field" style="margin:0"><label>End</label><input type="date" id="sbSampai"></div>'+
    '<div class="field" style="margin:0;flex:1;min-width:180px"><label>Cari FT / Mat.Doc / Keterangan</label><input id="sbQ" placeholder="contoh KAB 14, 4910935814, POMPA HBSM"></div>'+
    '<button type="button" class="btn" id="sbExport">Export CSV</button></div>'+
    '</div>'+
    '<div id="sbIsi"><div class="empty">Memuat…</div></div>';
  $('#sbDari').value=SB.dari; $('#sbSampai').value=SB.sampai; $('#sbQ').value=SB.q;
  $('#sbDari').onchange=function(){ SB.dari=this.value; sbAmbil(); };
  $('#sbSampai').onchange=function(){ SB.sampai=this.value; sbAmbil(); };
  var t; $('#sbQ').oninput=function(){ SB.q=this.value; clearTimeout(t); t=setTimeout(sbAmbil,300); };
  $('#sbExport').onclick=sbExport;
  sbPasangTabs();
  sbAmbil();
}
function sbAmbil(){
  run('apiStockBibInit',S.token,{dari:SB.dari,sampai:SB.sampai,q:SB.q,kategori:SB.tab==='SEMUA'?'':SB.tab}).then(function(R){
    if(S.page!=='fu-stock-bib') return; SB.data=R; sbGambar();
  }).catch(function(e){ fail(e); if($('#sbIsi')) $('#sbIsi').innerHTML='<div class="empty">'+esc(e.message)+'</div>'; });
}
function sbKartu(kunci,nama,x){
  var merah=x.closing<0, aktif=SB.tab===kunci;
  if(kunci==='SEMUA'){
    return '<button type="button" data-sbcard="'+kunci+'" class="card" style="padding:16px;flex:1.4;min-width:200px;text-align:left;cursor:pointer;background:#13235b;border:2px solid '+(aktif?'#7db4ff':'#13235b')+';box-shadow:0 6px 18px rgba(19,35,91,.25)">'+
      '<div style="color:#9fc7ff;font-weight:800;letter-spacing:.08em;text-transform:uppercase;font-size:12px">'+esc(nama)+'</div>'+
      '<div style="font-size:30px;font-weight:800;color:#ffffff;line-height:1.15;margin:4px 0">'+sbN(x.closing)+' L</div>'+
      '<div style="color:#c9dcff;font-size:12px">Closing stock gabungan BIB, ENVIRO, dan ASI</div></button>';
  }
  return '<button type="button" data-sbcard="'+kunci+'" class="card" style="padding:16px;flex:1;min-width:160px;text-align:left;cursor:pointer;background:#ffffff;border:2px solid '+(aktif?'#13235b':'#d5dbe5')+'">'+
    '<div style="color:#64748b;font-weight:800;letter-spacing:.08em;text-transform:uppercase;font-size:12px">'+esc(nama)+'</div>'+
    '<div style="font-size:26px;font-weight:800;color:'+(merah?'#c81e1e':'#0b7a43')+';line-height:1.15;margin:4px 0">'+sbN(x.closing)+' L</div>'+
    '<div style="font-size:12px;font-weight:700;color:'+(merah?'#c81e1e':'#0b7a43')+'">'+sbStatus(x.status)+'</div></button>';
}
function sbSummaryRows(R){
  if(SB.tab!=='SEMUA') return R.bulanan[SB.tab]||[];
  var peta={};
  ['GA','ENVIRO','ASI'].forEach(function(k){ (R.bulanan[k]||[]).forEach(function(m){
    var key=m.tahun*100+m.bulan;
    if(!peta[key]) peta[key]={tahun:m.tahun,bulan:m.bulan,namaBulan:m.namaBulan,opening:0,terima:0,pakai:0,closing:0};
    peta[key].opening+=m.opening; peta[key].terima+=m.terima; peta[key].pakai+=m.pakai; peta[key].closing+=m.closing;
  }); });
  return Object.keys(peta).sort().map(function(k){ var m=peta[k]; m.status=m.closing<0?'DEFISIT':'SURPLUS'; return m; });
}
function sbGambar(){
  var R=SB.data; if(!R) return;
  var h='<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:12px">'+
    sbKartu('SEMUA','Total BIB Closing',R.totalTanpaHbsm)+
    sbKartu('GA','BIB',R.ringkas.GA)+sbKartu('ENVIRO','ENVIRO',R.ringkas.ENVIRO)+
    sbKartu('ASI','ASI',R.ringkas.ASI)+'</div>';
  h+='<h3 style="margin:14px 0 8px">Overview</h3><div class="card tc"><table><thead><tr><th>Kategori</th><th>Pengembalian</th><th>Stok Awal</th><th>Penerimaan</th><th>Pengeluaran</th><th>Closing Stock</th><th>Status</th></tr></thead><tbody>'+
    ['GA','ENVIRO','ASI'].map(function(k){ var x=R.ringkas[k];
      return '<tr data-sbcard="'+k+'" style="cursor:pointer"><td>'+sbLabel(k)+'</td><td>'+sbN(x.pengembalian)+'</td><td>'+sbN(x.stokAwal)+'</td><td>'+sbN(x.penerimaan)+'</td><td>'+sbN(x.pengeluaran)+'</td><td>'+sbN(x.closing)+'</td><td>'+sbStatus(x.status)+'</td></tr>'; }).join('')+
    '<tr data-sbcard="SEMUA" style="cursor:pointer"><td><b>Total BIB</b></td><td>'+sbN(R.totalTanpaHbsm.pengembalian)+'</td><td>'+sbN(R.totalTanpaHbsm.stokAwal)+'</td><td>'+sbN(R.totalTanpaHbsm.penerimaan)+'</td><td>'+sbN(R.totalTanpaHbsm.pengeluaran)+'</td><td>'+sbN(R.totalTanpaHbsm.closing)+'</td><td>'+sbStatus(R.totalTanpaHbsm.status)+'</td></tr>'+
    '</tbody></table></div>';
  var sum=sbSummaryRows(R);
  h+='<h3 style="margin:14px 0 8px">Summary Transaction — '+sbLabel(SB.tab)+'</h3>'+
    '<div class="card tc"><table><thead><tr><th>Tahun</th><th>Bulan</th><th>Stok Awal</th><th>Penerimaan</th><th>Pengeluaran</th><th>Closing Stock</th><th>Status</th></tr></thead><tbody>'+
    (sum.length?sum.map(function(m){ return '<tr><td>'+m.tahun+'</td><td>'+esc(m.namaBulan.charAt(0)+m.namaBulan.slice(1).toLowerCase())+'</td><td>'+sbN(m.opening)+'</td><td>'+sbN(m.terima)+'</td><td>'+sbN(m.pakai)+'</td><td>'+sbN(m.closing)+'</td><td>'+sbStatus(m.status)+'</td></tr>'; }).join(''):'<tr><td colspan="7">Tidak ada data periode ini</td></tr>')+
    '</tbody></table></div>';
  var qtyTerima=0,qtyPakai=0;
  R.rows.forEach(function(x){ if(x.jenis==='terima') qtyTerima+=Number(x.qty)||0; else qtyPakai+=Number(x.qty)||0; });
  h+='<h3 style="margin:14px 0 8px">Transaction — '+sbLabel(SB.tab)+' ('+R.totalBaris+' baris · Terima '+sbN(qtyTerima)+' L · Pakai '+sbN(qtyPakai)+' L)</h3>'+
    '<div class="card tc"><table><thead><tr><th>Kategori</th><th>Jenis</th><th>Tanggal/Periode</th><th>FT</th><th>Pengembalian</th><th>Mat.Doc</th><th>Qty (L)</th><th>Keterangan</th><th>Sumber</th></tr></thead><tbody>'+
    (R.rows.length?R.rows.map(function(x){
      return '<tr data-sbdetail="'+x.id+'" style="cursor:pointer" title="Klik untuk detail"><td>'+sbLabel(x.kategori)+'</td><td>'+(x.jenis==='terima'?'Terima':'Pakai')+'</td><td>'+esc(x.tanggal?sbTgl(x.tanggal):(x.periode_teks||((x.periode||'')+' '+x.tahun)))+'</td><td>'+esc(x.ft||'-')+'</td><td>'+esc(x.pengembalian_ke||'-')+'</td><td>'+esc(x.mat_doc||'-')+'</td><td>'+sbN(x.qty)+'</td><td>'+esc(x.keterangan||'-')+'</td><td>'+esc(x.sumber||'-')+'</td></tr>';
    }).join(''):'<tr><td colspan="9">Tidak ada baris cocok</td></tr>')+'</tbody></table></div>';
  $('#sbIsi').innerHTML=h;
  $('#sbIsi').querySelectorAll('[data-sbcard]').forEach(function(b){ b.onclick=function(){ SB.tab=b.dataset.sbcard; sbAmbil(); }; });
  $('#sbIsi').querySelectorAll('[data-sbdetail]').forEach(function(tr){ tr.onclick=function(){
    var x=R.rows.filter(function(r){ return String(r.id)===tr.dataset.sbdetail; })[0]; if(!x) return;
    modal('Detail Monitoring Stock BIB',
      '<table><tbody>'+
      [['Kategori',sbLabel(x.kategori)],['Jenis',x.jenis==='terima'?'Penerimaan':'Pemakaian'],
       ['Tanggal/Periode',x.tanggal?sbTgl(x.tanggal):(x.periode_teks||((x.periode||'')+' '+x.tahun))],
       ['FT',x.ft||'-'],['Pengembalian',x.pengembalian_ke||'-'],['Mat.Doc',x.mat_doc||'-'],
       ['Qty',sbN(x.qty)+' L'],['Keterangan',x.keterangan||'-'],['Sumber',x.sumber||'-'],['Oleh',x.oleh||'-']]
      .map(function(p){ return '<tr><td style="font-weight:700;padding:6px 12px 6px 0">'+p[0]+'</td><td>'+esc(p[1])+'</td></tr>'; }).join('')+
      '</tbody></table>','<button type="button" class="btn acc" onclick="closeModal()">Tutup</button>');
  }; });
}
function sbExport(){
  var R=SB.data; if(!R) return;
  var csv='Kategori,Jenis,Tanggal,Tahun,Bulan,FT,Pengembalian,Mat.Doc,Qty,Keterangan,Sumber\n'+R.rows.map(function(x){
    return [sbLabel(x.kategori),x.jenis,x.tanggal||'',x.tahun,x.bulan,x.ft||'',x.pengembalian_ke||'',x.mat_doc||'',x.qty,x.keterangan||'',x.sumber||'']
      .map(function(v){ return '"'+String(v).replace(/"/g,'""')+'"'; }).join(',');
  }).join('\n');
  var a=document.createElement('a'); a.href=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv'}));
  a.download='stock-bib.csv'; a.click(); setTimeout(function(){ URL.revokeObjectURL(a.href); },4000);
}

/* Voucher BIB: tarik iServe, bandingkan SAP & SS6 jendela H-7..H+7. */
var VB={dari:'',sampai:'',q:'',status:'',manager:'',data:null};
function sbTabs(){
  var b=function(v,label){ return '<button type="button" class="btn'+(SB.view===v?' acc':'')+'" data-sbview="'+v+'">'+label+'</button>'; };
  return '<div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap">'+b('stock','Monitoring Stock BIB')+b('voucher','Voucher BIB')+'</div>';
}
function sbPasangTabs(){
  document.querySelectorAll('[data-sbview]').forEach(function(x){ x.onclick=function(){ SB.view=x.dataset.sbview; pgStockBib(); }; });
}
function pgVoucherBib(){
  $('#page').innerHTML=pageH('Voucher BIB','','<span id="sbTools"></span>')+sbTabs()+
    '<div class="card" style="padding:12px;margin-bottom:12px"><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:end">'+
    '<div class="field" style="margin:0"><label>Start voucher</label><input type="date" id="vbDari"></div>'+
    '<div class="field" style="margin:0"><label>End voucher</label><input type="date" id="vbSampai"></div>'+
    '<div class="field" style="margin:0"><label>Status</label><select id="vbStatus"><option value="">Semua status</option><option>COCOK</option><option>SAP SAJA</option><option>SS6 SAJA</option><option>BELUM ADA</option><option>PO PENERIMAAN</option></select></div>'+
    '<div class="field" style="margin:0"><label>Manager</label><select id="vbManager"><option value="">Semua manager</option><option>GA</option><option>Enviro</option><option>Project GTA</option></select></div>'+
    '<div class="field" style="margin:0;flex:1;min-width:180px"><label>Cari nomor / unit / PIC</label><input id="vbQ" placeholder="contoh FV-1-801, LV 0801, nama PIC"></div>'+
    '<button type="button" class="btn acc" id="vbTarik">Tarik Ulang iServe</button>'+
    '<button type="button" class="btn" id="vbExport">Export CSV</button></div>'+
    '<div style="font-size:12px;color:#64748b;margin-top:8px">Voucher station PT. PPA saja, ditarik dari export iServe Fuel Transaction (cache server, segar tiap 5 menit). Cocok = unit + liter sama di SAP/SS6 pada H-7 sampai H+7 dari tanggal voucher (SAP/SS6 bisa masuk sebelum voucher telat diinput, atau sesudah voucher sampai 7 hari). PO penerimaan bukan pengeluaran unit.</div></div>'+
    '<div id="vbIsi"><div class="empty">Memuat…</div></div>';
  sbPasangTabs();
  $('#vbDari').value=VB.dari; $('#vbSampai').value=VB.sampai; $('#vbQ').value=VB.q; $('#vbStatus').value=VB.status; $('#vbManager').value=VB.manager;
  $('#vbDari').onchange=function(){ VB.dari=this.value; vbAmbil(false); };
  $('#vbSampai').onchange=function(){ VB.sampai=this.value; vbAmbil(false); };
  $('#vbStatus').onchange=function(){ VB.status=this.value; vbGambar(); };
  $('#vbManager').onchange=function(){ VB.manager=this.value; vbGambar(); };
  var t; $('#vbQ').oninput=function(){ VB.q=this.value; clearTimeout(t); t=setTimeout(vbGambar,250); };
  $('#vbTarik').onclick=function(){ vbAmbil(true); };
  $('#vbExport').onclick=vbExport;
  vbAmbil(false);
}
function vbAmbil(paksa){
  if($('#vbIsi')) $('#vbIsi').innerHTML='<div class="empty">Menarik data iServe…</div>';
  run('apiVoucherBibInit',S.token,{dari:VB.dari,sampai:VB.sampai,paksa:paksa?'1':''}).then(function(R){
    if(S.page!=='fu-stock-bib'||SB.view!=='voucher') return;
    VB.data=R; VB.dari=R.dari; VB.sampai=R.sampai;
    if($('#vbDari')){ $('#vbDari').value=R.dari; $('#vbSampai').value=R.sampai; }
    vbGambar();
  }).catch(function(e){ fail(e); if($('#vbIsi')) $('#vbIsi').innerHTML='<div class="empty">'+esc(e.message)+'</div>'; });
}
function vbSaring(){
  var R=VB.data; if(!R) return [];
  var q=VB.q.toLowerCase();
  return R.rows.filter(function(x){
    return (!VB.status||x.status===VB.status)&&(!VB.manager||x.manager===VB.manager)&&
      (!q||[x.nomor,x.noLambung,x.namaUnit,x.unitMaster,x.picBib,x.station].some(function(v){ return String(v||'').toLowerCase().includes(q); }));
  });
}
function vbBadge(s){
  var c=s==='COCOK'?'#0b7a43':s==='BELUM ADA'?'#c81e1e':s==='PO PENERIMAAN'?'#475569':'#b45309';
  return '<span style="font-weight:800;color:'+c+'">'+s+'</span>';
}
function vbCocok(x){
  if(!x) return '<span style="color:#c81e1e">—</span>';
  return esc(x.unit)+'<br>'+sbTgl(x.tanggal)+' <b>'+(x.h>=0?'H+'+x.h:'H'+x.h)+'</b>'+(x.gabungan?' gabungan':'')+(x.ft?'<br>'+esc(x.ft):'');
}
function vbGambar(){
  var R=VB.data; if(!R||!$('#vbIsi')) return;
  var r=R.ringkas, rows=vbSaring();
  var kartu=function(label,nilai,sub,warna){
    return '<div class="card" style="padding:14px;flex:1;min-width:150px"><div style="color:#64748b;font-weight:800;letter-spacing:.06em;text-transform:uppercase;font-size:11px">'+label+'</div>'+
      '<div style="font-size:24px;font-weight:800;color:'+warna+';line-height:1.2">'+nilai+'</div><div style="font-size:12px;color:#64748b">'+sub+'</div></div>';
  };
  var h='<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:12px">'+
    kartu('Voucher',sbN(r.total),sbN(Math.round(r.liter))+' L · '+sbTgl(R.dari)+' s/d '+sbTgl(R.sampai),'#13235b')+
    kartu('Cocok SAP+SS6',sbN(r.cocok),'dalam H-7..H+7','#0b7a43')+
    kartu('SAP saja',sbN(r.sapSaja),'SS6 belum ada','#b45309')+
    kartu('SS6 saja',sbN(r.ss6Saja),'SAP belum ada','#b45309')+
    kartu('Belum ada',sbN(r.belum),sbN(Math.round(r.literBelum))+' L belum masuk SAP/SS6','#c81e1e')+(r.po?kartu('PO penerimaan',sbN(r.po),'bukan pengeluaran unit','#475569'):'')+'</div>';
  h+='<div style="font-size:12px;color:#64748b;margin-bottom:8px">Ditarik dari iServe: '+esc(new Date(R.ditarikPada).toLocaleString('id-ID'))+(R.dariCache?' (dari database, segar otomatis 5 menit; Tarik Ulang timpa dari iServe)':'')+' · tampil '+rows.length+' dari '+R.totalBaris+' voucher</div>';
  h+='<div class="card tc"><table><thead><tr><th>Tanggal Voucher</th><th>Nomor</th><th>Unit</th><th>Manager</th><th>Station / Fuel</th><th>Liter</th><th>SAP</th><th>SS6</th><th>Status</th></tr></thead><tbody>'+
    (rows.length?rows.map(function(x){
      return '<tr><td>'+sbTgl(x.tanggal)+'<br>'+esc(x.jam)+'</td><td>'+esc(x.nomor)+'</td><td>'+esc(x.noLambung)+(x.unitMaster&&x.unitMaster!==x.noLambung?'<br><b>'+esc(x.unitMaster)+'</b>':'')+'<br><span style="color:#64748b">'+esc(x.namaUnit)+' · '+esc(x.jenisUnit)+'</span></td>'+
        '<td>'+esc(x.manager)+'</td><td>'+esc(x.station)+'<br><span style="color:#64748b">'+esc(x.fuelType)+'</span></td><td>'+sbN(x.liter)+'</td>'+
        '<td>'+vbCocok(x.sap)+'</td><td>'+vbCocok(x.ss6)+'</td><td>'+vbBadge(x.status)+'</td></tr>';
    }).join(''):'<tr><td colspan="9">Tidak ada voucher cocok filter</td></tr>')+'</tbody></table></div>';
  $('#vbIsi').innerHTML=h;
}
function vbExport(){
  var rows=vbSaring(); if(!rows.length) return;
  var csv='Tanggal,Jam,Nomor,No Lambung,Nama Unit,Unit Master,Jenis Unit,Manager,Station,Fuel Type,Liter,PIC BIB,SAP Unit,SAP Tanggal,SAP H+,SS6 Unit,SS6 Tanggal,SS6 H+,Status\n'+rows.map(function(x){
    return [x.tanggal,x.jam,x.nomor,x.noLambung,x.namaUnit,x.unitMaster||'',x.jenisUnit,x.manager,x.station,x.fuelType,x.liter,x.picBib,
      x.sap?x.sap.unit:'',x.sap?x.sap.tanggal:'',x.sap?x.sap.h:'',x.ss6?x.ss6.unit:'',x.ss6?x.ss6.tanggal:'',x.ss6?x.ss6.h:'',x.status]
      .map(function(v){ return '"'+String(v??'').replace(/"/g,'""')+'"'; }).join(',');
  }).join('\n');
  var a=document.createElement('a'); a.href=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv'}));
  a.download='voucher-bib.csv'; a.click(); setTimeout(function(){ URL.revokeObjectURL(a.href); },4000);
}
