/* Monthly Backcharge BIB: laporan per kategori ASI / BIB / ENVIRO dari voucher
   iServe di database. Kategori unit di dalam tiap kategori: ASI = Dozer, Excha,
   Sarana, Tangki FS; BIB = Sarana, Drilling, Radar, FT; ENVIRO = HBSM FT,
   Sarana. GA = BIB, Enviro = ENVIRO (pompa HBSM), Project GTA = ASI.
   Buat/cetak BA: 1 BA per kategori (ASI sendiri, BIB sendiri, ENVIRO sendiri),
   di dalamnya halaman lampiran terpisah per kategori unit. Export report
   kategori aktif: sheet Excel terpisah per kategori unit. */
var BC={kat:'BIB',sub:'SARANA',dari:'',sampai:'',q:'',data:null};
var BC_KAT=['ASI','BIB','ENVIRO'];
var BC_SUB={ASI:['SARANA','EXCHA','DOZER','TANGKI FS'],BIB:['SARANA','DRILLING','RADAR','FT'],ENVIRO:['HBSM FT','SARANA']};
var BC_LBL={ASI:'ASI (sarana ASI + auger)',BIB:'BIB (GA / sarana)',ENVIRO:'ENVIRO (termasuk pompa HBSM)'};
function bcTgl(k){ return k?k.slice(8)+'/'+k.slice(5,7)+'/'+k.slice(0,4):'-'; }
function bcSubs(kat){ var out=BC_SUB[kat].slice(), sub=BC.data&&BC.data.ringkas&&BC.data.ringkas[kat]&&BC.data.ringkas[kat].sub;
  if(sub) Object.keys(sub).forEach(function(k){ if(out.indexOf(k)<0&&sub[k].transaksi) out.push(k); }); return out; }
function bcRows(kat,sub){ return ((BC.data&&BC.data.rows)||[]).filter(function(x){ return x.kategori===kat&&(!sub||x.subkategori===sub); }); }
function pgBaBackcharge(){
  baWordingLoad();
  if(!BC.dari){ var r=bauDefRng(); BC.dari=r[0]; BC.sampai=r[1]; }
  $('#page').innerHTML=pageH('Monthly Backcharge BIB','Berita Acara · laporan dipisah ASI, BIB, dan ENVIRO',
      baSelHtml()+baWordingBtn('backcharge-'+BC.kat.toLowerCase())+'<span class="rng"><input type="date" id="bcDari" value="'+BC.dari+'"><span>s/d</span><input type="date" id="bcSampai" value="'+BC.sampai+'"></span>'+
      '<button type="button" class="btn acc" id="bcExport">Export Report '+BC.kat+' (sheet per kategori unit)</button>'+
      '<button type="button" class="btn" id="bcExportAll">Export Semua (ASI/BIB/ENVIRO)</button>'+
      '<button type="button" class="btn" id="bcPrint">Cetak BA '+BC.kat+' (1 BA)</button>'+
      '<button type="button" class="btn-add" id="bcBuat"><i>'+BAU_IC.save+'</i>Buat BA '+BC.kat+' (1 BA)</button>')+
    '<div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap">'+BC_KAT.map(function(k){
      return '<button type="button" class="btn'+(BC.kat===k?' acc':'')+'" data-bckat="'+k+'">Laporan '+k+'</button>'; }).join('')+
    '<span style="flex:1"></span><input id="bcQ" placeholder="cari unit / nomor voucher / PIC" value="'+esc(BC.q)+'" style="min-width:220px"></div>'+
    '<div id="bcSub" style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap"></div>'+
    '<div id="bcIsi"><div class="empty">Memuat…</div></div>'+
    '<div class="card"><h3><span>BA tersimpan · '+BC.kat+' (1 BA, halaman terpisah per kategori unit)</span></h3><div class="tbl-wrap" id="bcDocsKat"><div class="empty">Memuat…</div></div></div>'+
    '<div class="card"><h3><span>BA tersimpan lama · SEMUA KATEGORI</span></h3><div class="tbl-wrap" id="bcDocsAll"><div class="empty">Memuat…</div></div></div>'+
    '<div class="card"><h3><span>BA tersimpan lama · '+BC.kat+' · '+BC.sub+' (per kategori unit)</span></h3><div class="tbl-wrap" id="bcDocs"><div class="empty">Memuat…</div></div></div>';
  baSelBind();
  var ch=function(){ var a=$('#bcDari').value,z=$('#bcSampai').value||a; if(!a) return; if(z<a) z=a; BC.dari=a; BC.sampai=z; BC.data=null; pgBaBackcharge(); };
  $('#bcDari').onchange=ch; $('#bcSampai').onchange=ch;
  document.querySelectorAll('[data-bckat]').forEach(function(b){ b.onclick=function(){ BC.kat=b.dataset.bckat; BC.sub=BC_SUB[BC.kat][0]; pgBaBackcharge(); }; });
  var t; $('#bcQ').oninput=function(){ BC.q=this.value; clearTimeout(t); t=setTimeout(bcGambar,250); };
  $('#bcExport').onclick=function(){ bcExportKat(BC.kat); };
  $('#bcExportAll').onclick=function(){ bcExport(BC_KAT.reduce(function(a,k){ return a.concat(bcSubs(k).map(function(s){ return [k,s]; })); },[])); };
  $('#bcPrint').onclick=bcPrint;
  $('#bcBuat').onclick=bcBuat;
  bcDocList(bcKeyKat(BC.kat),'#bcDocsKat','Belum ada BA '+BC.kat+' tersimpan');
  bcDocList(bcKeyAll(),'#bcDocsAll','Belum ada BA semua kategori tersimpan');
  bauDocList(bcKey(),'#bcDocs');
  if(BC.data&&BC.data.dari===BC.dari&&BC.data.sampai===BC.sampai) bcGambar(); else bcAmbil();
}
function bcAmbil(){
  run('apiBaBackcharge',S.token,{dari:BC.dari,sampai:BC.sampai}).then(function(R){
    if(S.page!=='tp-backcharge') return; BC.data=R; bcGambar();
  }).catch(function(e){ fail(e); if($('#bcIsi')) $('#bcIsi').innerHTML='<div class="empty">'+esc(e.message)+'</div>'; });
}
function bcGambar(){
  var R=BC.data; if(!R||!$('#bcIsi')) return;
  var q=BC.q.trim().toLowerCase();
  var rows=bcRows(BC.kat,BC.sub).filter(function(x){ return !q||[x.unit,x.nomor,x.picBib,x.picSpbu,x.keterangan].some(function(v){ return String(v||'').toLowerCase().indexOf(q)>=0; }); });
  var tot=rows.reduce(function(a,x){ return a+(Number(x.liter)||0); },0);
  var kartu=BC_KAT.map(function(k){ var x=R.ringkas[k]||{transaksi:0,liter:0,unit:0}, aktif=BC.kat===k;
    return '<button type="button" data-bckat="'+k+'" class="card" style="padding:16px;flex:1;min-width:180px;text-align:left;cursor:pointer;background:#ffffff;border:2px solid '+(aktif?'#13235b':'#d5dbe5')+'">'+
      '<div style="color:#64748b;font-weight:800;letter-spacing:.08em;text-transform:uppercase;font-size:12px">Laporan '+k+'</div>'+
      '<div style="font-size:26px;font-weight:800;color:#13235b;line-height:1.15;margin:4px 0">'+n0(x.liter)+' L</div>'+
      '<div style="font-size:12px;color:#64748b">'+n0(x.transaksi)+' transaksi · '+n0(x.unit)+' unit<br>'+esc(BC_LBL[k])+'</div></button>'; }).join('');
  var subRing=(R.ringkas[BC.kat]&&R.ringkas[BC.kat].sub)||{};
  if($('#bcSub')){ $('#bcSub').innerHTML=bcSubs(BC.kat).map(function(s){ var x=subRing[s]||{transaksi:0,liter:0};
      return '<button type="button" class="btn'+(BC.sub===s?' acc':'')+'" data-bcsub="'+esc(s)+'">'+BC.kat+' · '+esc(s)+' ('+n0(x.transaksi)+' · '+n0(x.liter)+' L)</button>'; }).join('');
    $('#bcSub').querySelectorAll('[data-bcsub]').forEach(function(b){ b.onclick=function(){ BC.sub=b.dataset.bcsub; pgBaBackcharge(); }; }); }
  $('#bcIsi').innerHTML='<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:12px">'+kartu+'</div>'+
    '<div class="card tc"><h3><span>Rincian Laporan '+BC.kat+' · '+BC.sub+' · '+fdate(BC.dari)+' – '+fdate(BC.sampai)+' ('+rows.length+' transaksi · '+n0(tot)+' L)</span></h3>'+
    '<div class="tbl-wrap"><table class="dense"><thead><tr><th>No</th><th>Tanggal</th><th>Jam</th><th>No Lambung / Unit</th><th>Kategori Unit</th><th>Jenis Unit</th><th>Fuel (Liter)</th><th>KM Unit</th><th>No Seri / Voucher</th><th>PIC BIB</th><th>Keterangan</th></tr></thead><tbody>'+
    (rows.length?rows.map(function(x,i){ return '<tr><td class="c">'+(i+1)+'</td><td class="c">'+bcTgl(x.tanggal)+'</td><td class="c">'+esc(x.jam||'-')+'</td><td><b>'+esc(x.unit||'-')+'</b></td><td>'+esc(x.subkategori||'-')+'</td><td>'+esc(x.jenisUnit&&x.jenisUnit!=='-'?x.jenisUnit:(x.tipe||'-'))+'</td><td class="r num">'+n0(x.liter)+'</td><td class="r num">'+(x.odometer?n0(x.odometer):'-')+'</td><td class="mono">'+esc(x.nomor)+'</td><td>'+esc(x.picBib||'-')+'</td><td>'+esc(x.keterangan||'-')+'</td></tr>'; }).join('')
      :'<tr><td colspan="11" class="empty">Tidak ada voucher '+BC.kat+' '+BC.sub+' pada periode ini</td></tr>')+
    '</tbody><tfoot><tr><td colspan="6"><b>TOTAL '+BC.kat+' '+BC.sub+'</b></td><td class="r num"><b>'+n0(tot)+'</b></td><td colspan="4"></td></tr></tfoot></table></div>'+
    '<div style="font-size:12px;color:#64748b;margin-top:8px">Sumber: voucher iServe station PT. PPA yang tersimpan di database. Kategori mengikuti pengeluaran Stock BIB: GA = BIB, Enviro = ENVIRO termasuk pompa HBSM, Project GTA = ASI termasuk auger. Kategori unit ASI: Dozer, Excha, Sarana, Tangki FS dijadikan 1 BA ASI dengan halaman terpisah per kategori unit. BIB: Sarana, Drilling, Radar, FT. ENVIRO: HBSM FT dan Sarana. PO penerimaan DO tangki tidak masuk laporan backcharge.</div></div>';
  $('#bcIsi').querySelectorAll('[data-bckat]').forEach(function(b){ b.onclick=function(){ BC.kat=b.dataset.bckat; BC.sub=BC_SUB[BC.kat][0]; pgBaBackcharge(); }; });
}
function bcSheet(pair,sheetUnitSaja){
  var kat=pair[0], sub=pair[1], rows=bcRows(kat,sub), tot=rows.reduce(function(a,x){ return a+(Number(x.liter)||0); },0);
  var aoa=[['BERITA ACARA PENGISIAN FUEL UNIT PT. BORNEO INDOBARA — LAPORAN '+kat+' · KATEGORI UNIT '+sub],
    ['Periode '+bcTgl(BC.dari)+' s/d '+bcTgl(BC.sampai)+' · oleh PT. Putra Perkasa Abadi · '+BC_LBL[kat]+' · kategori unit '+sub],
    ['No','Tanggal','Jam','No Lambung / Unit','Kategori Unit','Jenis Unit','Fuel (Liter)','KM Unit','No Seri / Voucher','PIC BIB','Keterangan']];
  rows.forEach(function(x,i){ aoa.push([i+1,bcTgl(x.tanggal),x.jam||'',x.unit||'',x.subkategori||'',x.jenisUnit&&x.jenisUnit!=='-'?x.jenisUnit:(x.tipe||''),Number(x.liter)||0,x.odometer||'',x.nomor,x.picBib||'',x.keterangan||'']); });
  aoa.push(['','','','','','TOTAL',tot,'','','','']);
  return {name:(sheetUnitSaja?sub:(kat+' '+sub)).slice(0,31),aoa:aoa,cols:[6,12,8,26,14,16,13,12,24,20,24],opts:{totalCol:5,ctr:[0,1,2],dec:[]}};
}
/* Export 1 kategori (mis. ASI): satu file, sheet terpisah per kategori unit
   (DOZER / EXCHA / SARANA / TANGKI FS). */
function bcExportKat(kat){
  if(!BC.data){ toast('Data belum termuat'); return; }
  var pairs=bcSubs(kat).map(function(sub){ return [kat,sub]; });
  fcXlsxDownload(pairs.map(function(pair){ return bcSheet(pair,true); }),'BACKCHARGE_'+kat+'_PER_KATEGORI_UNIT_'+BC.dari+'_'+BC.sampai+'.xlsx');
  toast('Export report '+kat+' diunduh, sheet per kategori unit: '+pairs.map(function(p){ return p[1]; }).join(', '));
}
function bcExport(pairs){
  if(!BC.data){ toast('Data belum termuat'); return; }
  fcXlsxDownload(pairs.map(function(pair){ return bcSheet(pair,false); }),'BACKCHARGE_ASI_BIB_ENVIRO_PER_KATEGORI_UNIT_'+BC.dari+'_'+BC.sampai+'.xlsx');
  toast('Export report semua kategori diunduh, sheet per kategori unit');
}
function bcKey(){ return 'MONTHLY BACKCHARGE BIB · '+BC.kat+' · '+BC.sub; }
function bcKeyKat(kat){ return 'MONTHLY BACKCHARGE BIB · '+kat; }
function bcKeyLama(){ return bcKeyKat(BC.kat); }
function bcDoc(){
  var rows=bcRows(BC.kat,BC.sub), tot=rows.reduce(function(a,x){ return a+(Number(x.liter)||0); },0), now=new Date();
  return baWordingApplyDoc('backcharge-'+BC.kat.toLowerCase(),{key:bcKey(),mode:'TABLE',from:BC.dari,to:BC.sampai,
    judul:'BERITA ACARA PENGISIAN FUEL UNIT '+BC.kat+' '+BC.sub,perihal:'BACKCHARGE FUEL UNIT '+BC_LBL[BC.kat].toUpperCase()+' · '+BC.sub,tempat:'PPA SITE BIB',
    intro:'Pada hari '+BA_HARI[now.getDay()]+', '+baTgl(now)+' telah dilakukan rekapitulasi pengisian fuel unit PT. Borneo Indobara kategori '+BC.kat+' '+BC.sub+' periode tanggal '+baKey(BC.dari,'-')+' sampai tanggal '+baKey(BC.sampai,'-')+' sebanyak '+rows.length+' transaksi dengan total '+n0(tot)+' liter, dengan rincian sebagai berikut :',
    penutup:'Demikian Berita Acara ini dibuat untuk dapat dipergunakan sebagaimana mestinya.',kota:'Tanah Bumbu',tgl:now.toISOString().slice(0,10),
    table:{mode:'TABLE',nred:0,
      cols:[{h:'No',a:'c'},{h:'Tanggal',a:'c'},{h:'Unit'},{h:'Fuel (Liter)',a:'r'},{h:'KM Unit',a:'r'},{h:'No Seri / Voucher'}],
      rows:rows.map(function(x,i){ return {c:[String(i+1),bcTgl(x.tanggal),x.unit||'-',n0(x.liter),x.odometer?n0(x.odometer):'-',x.nomor]}; }),
      foot:['','','TOTAL',n0(tot),'','']}},{kategori:BC.kat,total:n0(tot),transaksi:rows.length});
}
function bcKeyAll(){ return 'MONTHLY BACKCHARGE BIB · SEMUA KATEGORI'; }
function bcPairs(){ return BC_KAT.reduce(function(a,k){ return a.concat(bcSubs(k).map(function(x){ return [k,x]; })); },[]); }
function bcDocKat(kat){
  var now=new Date(), no=0, flat=[], sections=[], totAll=0, trxAll=0;
  bcSubs(kat).map(function(sub){ return [kat,sub]; }).forEach(function(pair){
    var kat=pair[0], sub=pair[1], rows=bcRows(kat,sub), tot=rows.reduce(function(a,x){ return a+(Number(x.liter)||0); },0);
    sections.push({kat:kat,sub:sub,transaksi:rows.length,total:tot});
    trxAll+=rows.length; totAll+=tot;
    rows.forEach(function(x){ flat.push({c:[String(++no),bcTgl(x.tanggal),kat,sub,x.unit||'-',n0(x.liter),x.odometer?n0(x.odometer):'-',x.nomor]}); });
  });
  return baWordingApplyDoc('backcharge-'+kat.toLowerCase(),{key:bcKeyKat(kat),kat:kat,mode:'TABLE',from:BC.dari,to:BC.sampai,
    judul:'BERITA ACARA PENGISIAN FUEL UNIT PT. BORNEO INDOBARA — '+kat,perihal:'BACKCHARGE FUEL UNIT '+BC_LBL[kat].toUpperCase(),tempat:'PPA SITE BIB',
    intro:'Pada hari '+BA_HARI[now.getDay()]+', '+baTgl(now)+' telah dilakukan rekapitulasi pengisian fuel unit PT. Borneo Indobara kategori '+kat+' periode tanggal '+baKey(BC.dari,'-')+' sampai tanggal '+baKey(BC.sampai,'-')+' sebanyak '+trxAll+' transaksi dengan total '+n0(totAll)+' liter. Berita Acara ini satu dokumen untuk kategori '+kat+'; rincian dibedakan per kategori unit ('+bcSubs(kat).join(', ')+') dan dipisah per halaman, dengan ringkasan sebagai berikut :',
    penutup:'Demikian Berita Acara ini dibuat untuk dapat dipergunakan sebagaimana mestinya.',kota:'Tanah Bumbu',tgl:now.toISOString().slice(0,10),
    table:{mode:'TABLE',nred:0,sections:sections,
      cols:[{h:'No',a:'c'},{h:'Tanggal',a:'c'},{h:'Kategori',a:'c'},{h:'Kategori Unit'},{h:'Unit'},{h:'Fuel (Liter)',a:'r'},{h:'KM Unit',a:'r'},{h:'No Seri / Voucher'}],
      rows:flat,foot:['','','','','TOTAL',n0(totAll),'','']}},{kategori:kat,total:n0(totAll),transaksi:trxAll});
}
function bcDocList(key,sel,kosong){
  return runC('apiBaDocs',S.token,key).then(function(L){ var box=$(sel); if(!box) return;
    box.innerHTML='<table class="dense"><thead><tr><th>Nomor</th><th>Periode</th><th>Dibuat</th><th>Revisi</th><th>Terakhir edit</th><th></th></tr></thead><tbody>'+
      (L.map(function(d,i){ var e=(d.edits||[])[d.edits?d.edits.length-1:0]; return '<tr><td class="mono"><b>'+esc(d.nomor)+'</b></td><td>'+fdate(d.from)+' – '+fdate(d.to)+'</td><td>'+esc(d.createdBy)+'<br><small class="mu">'+esc(d.createdAt)+'</small></td>'+
        '<td class="c">'+(d.rev?'<span class="chip warn">REV-'+d.rev+'</span>':'<span class="chip ok">ASLI</span>')+'</td><td>'+(e?esc(e.pengganti)+' · '+esc(e.alasan)+'<br><small class="mu">diketahui '+esc(e.gl)+' · '+esc(e.at)+'</small>':'<span class="mu">-</span>')+'</td>'+
        '<td class="c nowrap"><button class="btn sm" data-p="'+i+'">🖨 Print</button> <button class="btn ghost sm" data-e="'+i+'">Edit</button></td></tr>'; }).join('')||'<tr><td colspan="6" class="empty">'+esc(kosong)+'</td></tr>')+'</tbody></table>';
    box.querySelectorAll('[data-p]').forEach(function(x){ x.onclick=function(){ bcPrintDoc(L[+x.dataset.p]); }; });
    box.querySelectorAll('[data-e]').forEach(function(x){ x.onclick=function(){ bauEdit1(L[+x.dataset.e],function(){ rcClear(); bcDocList(key,sel,kosong); }); }; });
  }).catch(fail);
}
function bcBuat(){
  if(!BC.data){ toast('Data belum termuat, tunggu sebentar'); return; }
  var kat=BC.kat, doc=bcDocKat(kat);
  if(!doc.table.rows.length){ toast('Tidak ada transaksi '+kat+' pada periode ini, BA tidak dibuat'); return; }
  bauGl().then(function(gl){
    var sg=baWordingSg('backcharge-'+kat.toLowerCase(),lsGet('baSig')||[[S.user.name,'Admin Fuel'],['Ahmad Zaenal Muntaha','Group Leader Fuel'],['Bayu Setiawan','Act. Sect. Head SCM-Fuel']]);
    modal('BUAT BERITA ACARA',
      '<div class="tf"><div class="tk-info"><span>'+esc(bcKeyKat(kat))+'</span><span>1 BA '+kat+' · halaman terpisah per kategori unit ('+bcSubs(kat).join(', ')+')</span><span>'+fdate(BC.dari)+' – '+fdate(BC.sampai)+'</span></div>'+
      '<div class="tf-sec"><div class="tf-lb">Penandatangan</div>'+bauSigH(sg,gl)+'</div><div class="hint">Satu nomor BA untuk kategori '+kat+' saja; kategori unit di dalamnya dibedakan per halaman lampiran. Nomor BA otomatis. Isi BA tidak ikut berubah bila data voucher berubah; ubah lewat Edit di BA tersimpan.</div></div>',
      '<button class="btn ghost" data-close>Batal</button><span class="sp"></span><button class="btn" id="bcGo">Buat BA</button>');
    $('#modalRoot .modal').classList.add('m-sm');
    $('#bcGo').onclick=function(){ var b=this, sgn=bauSigRead(); if(sgn.some(function(x){return !x[0];})){ toast('Nama penandatangan wajib diisi'); return; } lsSet('baSig',sgn); b.disabled=true;
      doc.sg=sgn;
      run('apiBaDocSave',S.token,doc,null).then(function(d){ toast('BA '+d.nomor+' tersimpan');
        modal('BA TERSIMPAN','<div class="tf"><div class="bau-done"><small>Nomor</small><b>'+esc(d.nomor)+'</b><span>'+esc(bcKeyKat(kat))+' · '+fdate(d.from)+' – '+fdate(d.to)+'</span></div></div>',
          '<button class="btn ghost" data-close>Tutup</button><span class="sp"></span><button class="btn" id="bcP">🖨 Print sekarang</button>');
        $('#modalRoot .modal').classList.add('m-sm'); $('#bcP').onclick=function(){ closeModal(); bcPrintDoc(d); };
        rcClear(); bcDocList(bcKeyKat(kat),'#bcDocsKat','Belum ada BA '+kat+' tersimpan'); }).catch(function(e){ b.disabled=false; fail(e); }); };
  });
}
function bcPrint(){
  if(!BC.data){ toast('Data belum termuat'); return; }
  var doc=bcDocKat(BC.kat); doc.id='backcharge-'+BC.kat.toLowerCase()+'-'+BC.dari+'-'+BC.sampai; doc.nomor='(belum disimpan)';
  doc.sg=baWordingSg('backcharge-'+BC.kat.toLowerCase(),lsGet('baSig')||[[S.user.name,'Admin Fuel'],['Ahmad Zaenal Muntaha','Group Leader Fuel'],['Bayu Setiawan','Act. Sect. Head SCM-Fuel']]);
  bcPrintDoc(doc);
}
/* Cetak 1 BA per kategori: halaman 1 ringkasan per kategori unit, lalu tiap
   kategori unit mulai halaman baru. BA lama semua kategori tetap tercetak
   dengan cara yang sama. Baris dikelompokkan ulang dari table.rows supaya
   hasil Edit BA tetap tercetak benar.
   BA tersimpan lama (sebelum sections) hanya punya 6 kolom dan belum punya
   kategori unit di barisnya; saat cetak saja kategori unit diturunkan dari
   nama unit dengan aturan yang sama seperti backend subkategoriBackcharge,
   supaya lampiran ASI/BIB/ENVIRO tetap pisah per kategori unit. UI dan data
   tersimpan tidak diubah. */
function bcSubDariUnit(kat,unit){
  var u=String(unit||'').trim().toUpperCase();
  if(kat==='ASI'){
    if(/\bFS[-\s]?0*\d|FUEL\s*SKID|TANGKI\s*FS/.test(u)) return 'TANGKI FS';
    if(/\bEX[-\s]?\d|EXCHA|BMEX|E0*1ASI|E-BIB-ASI|BMT\s+EX/.test(u)) return 'EXCHA';
    if(/\bDZ[-\s]?\d|DOZER|BMDZ/.test(u)) return 'DOZER';
    if(/\bLV\b|ASI\s+LV|LV\s+ASI/.test(u)) return 'SARANA';
    return 'LAINNYA';
  }
  if(kat==='BIB'){
    if(/DRILL|RIG\b|JERIGEN|DERIGEN/.test(u)) return 'DRILLING';
    if(/RADAR/.test(u)) return 'RADAR';
    if(/FT-BIB|FIRE\s*TRUCK|\bBIB\s*0*120\b/.test(u)) return 'FT';
    if(/GENSET|POMPA/.test(u)) return 'LAINNYA';
    return 'SARANA';
  }
  if(kat==='ENVIRO') return /HBSM[-\s]*FT/.test(u)?'HBSM FT':'SARANA';
  return 'LAINNYA';
}
function bcKatDoc(doc){
  if(doc.kat&&BC_SUB[doc.kat]) return doc.kat;
  var p=String(doc.key||'').split(' · ');
  if(p[1]==='SEMUA KATEGORI') return '';
  return BC_SUB[p[1]]?p[1]:'';
}
function bcIsBackchargeDoc(doc){
  return !!doc&&!!doc.table&&(/^MONTHLY BACKCHARGE BIB/.test(String(doc.key||''))||!!doc.table.sections);
}
function bcPrintRows(doc){
  var katDoc=bcKatDoc(doc);
  return ((doc.table&&doc.table.rows)||[]).map(function(r){
    var c=(r&&r.c)||[];
    if(c.length>=8) return {c:c};
    /* format lama: No, Tanggal, Unit, Fuel, KM, Voucher */
    var kat=katDoc||'BIB';
    return {c:[c[0],c[1],kat,bcSubDariUnit(kat,c[2]),c[2],c[3],c[4],c[5]]};
  });
}
function bcPrintDoc(doc){
  if(!bcIsBackchargeDoc(doc)){ bauPrint(doc); return; }
  var w=window.open('','_blank'); if(!w){ toast('Pop-up diblokir browser. Izinkan pop-up untuk situs ini.',6000); return; }
  w.document.write('<p style="font-family:Arial;padding:40px;color:#555">Menyiapkan Berita Acara…</p>');
  run('apiBaNomor',S.token,'BADOC|'+doc.id,doc.from,doc.to).then(function(r){
    w.document.open(); w.document.write(bcHtmlAll(doc,r.n)); w.document.close();
    baPrintWin(w);
  }).catch(function(e){ w.close(); fail(e); });
}

/* Kolom lampiran ngepres isi (Ocep: bukan huruf diperkecil): lebar mm
   dihitung dari isi terpanjang di lampiran itu, huruf tabel 9pt terbaca.
   No/tanggal/fuel/KM sempit, Unit dan No Seri/Voucher secukupnya;
   tabel tidak dipaksa melebar penuh bila isinya pendek. */
function bcTxtMm(v){
  var t=String(v==null?'':v), w=0;
  for(var i=0;i<t.length;i++){ var ch=t[i];
    w+=ch===' '?0.9:/[0-9]/.test(ch)?1.6:/[MW]/.test(ch)?2.4:/[A-Z]/.test(ch)?1.85:/[a-z]/.test(ch)?1.55:1.0; }
  return w+4;
}
function bcColMm(rows){
  var idx=[0,1,4,5,6,7], head=['NO','TANGGAL','UNIT','FUEL (LITER)','KM UNIT','NO SERI / VOUCHER'];
  var floor=[10,23,24,25,22,36], cap=[13,27,52,30,34,52];
  var w=idx.map(function(j,k){
    var m=bcTxtMm(head[k]);
    rows.forEach(function(r){ m=Math.max(m,bcTxtMm(r.c[j])); });
    return Math.min(cap[k],Math.max(floor[k],m));
  });
  var tot=w.reduce(function(a,b){return a+b;},0);
  if(tot>174) w=w.map(function(x){ return x*174/tot; });
  return w;
}
function bcHead(rows){
  var w=bcColMm(rows), tot=w.reduce(function(a,b){return a+b;},0);
  return '<table class="dt" style="width:'+tot.toFixed(1)+'mm"><colgroup>'+w.map(function(x){return '<col style="width:'+x.toFixed(1)+'mm">';}).join('')+'</colgroup><thead><tr><th>NO</th><th>TANGGAL</th><th>UNIT</th><th>FUEL (LITER)</th><th>KM UNIT</th><th>NO SERI / VOUCHER</th></tr></thead><tbody>';
}
function bcHtmlAll(doc,n){
  var T=doc.table, tg=new Date((doc.tgl||new Date().toISOString().slice(0,10))+'T00:00:00'), now=new Date();
  var num=function(v){ return Number(String(v==null?'':v).replace(/\./g,'').replace(',','.'))||0; };
  var grup={}; bcPrintRows(doc).forEach(function(r){ var k=r.c[2]+'|'+r.c[3]; (grup[k]=grup[k]||[]).push(r); });
  var dasar=T.sections&&T.sections.length?T.sections:(function(){
    var kat=bcKatDoc(doc), kats=kat?[kat]:BC_KAT, out=[];
    kats.forEach(function(k){ BC_SUB[k].forEach(function(sub){ out.push({kat:k,sub:sub}); }); });
    return out;
  })();
  var sections=dasar.map(function(s){ var rows=grup[s.kat+'|'+s.sub]||[];
    return {kat:s.kat,sub:s.sub,rows:rows,total:rows.reduce(function(a,r){ return a+num(r.c[5]); },0)}; });
  Object.keys(grup).forEach(function(k){ if(!sections.some(function(s){ return s.kat+'|'+s.sub===k; })){
    var p=k.split('|'); sections.push({kat:p[0],sub:p[1],rows:grup[k],total:grup[k].reduce(function(a,r){ return a+num(r.c[5]); },0)}); } });
  var totAll=sections.reduce(function(a,s){ return a+s.total; },0), trxAll=sections.reduce(function(a,s){ return a+s.rows.length; },0);
  var CAP=216, H_TH=8, H_ROW=6.4, H_TOT=6.8, H_CLOSE=54; /* ba-penutup: penutup rapat nyata +-54 (dulu 64) */
  var pages=[];
  var intro='<h1>'+esc(doc.judul)+'</h1><h2>NO: '+esc(doc.nomor)+'</h2><table class="meta"><tr><td>Perihal</td><td>: '+esc(doc.perihal)+'</td></tr><tr><td>Tempat</td><td>: '+esc(doc.tempat)+'</td></tr></table><p class="in">'+esc(doc.intro)+'</p>';
  var satuKat=sections.length&&sections.every(function(s){ return s.kat===sections[0].kat; })?sections[0].kat:'';
  var ring='<h3>'+(satuKat?'RINGKASAN KATEGORI '+esc(satuKat)+' · PER KATEGORI UNIT':'RINGKASAN SEMUA KATEGORI · PER KATEGORI UNIT')+'</h3><table class="dt" style="width:132mm"><colgroup><col style="width:10mm"><col style="width:26mm"><col style="width:42mm"><col style="width:24mm"><col style="width:30mm"></colgroup><thead><tr><th>NO</th><th>KATEGORI</th><th>KATEGORI UNIT</th><th>TRANSAKSI</th><th>FUEL (LITER)</th></tr></thead><tbody>'+
    sections.map(function(s,i){ return '<tr><td>'+(i+1)+'</td><td><b>'+esc(s.kat)+'</b></td><td class="l">'+esc(s.sub)+'</td><td class="r">'+n0(s.rows.length)+'</td><td class="r">'+n0(s.total)+'</td></tr>'; }).join('')+
    '<tr class="tot"><td colspan="3">TOTAL '+(satuKat?esc(satuKat):'SEMUA KATEGORI')+'</td><td class="r">'+n0(trxAll)+'</td><td class="r">'+n0(totAll)+'</td></tr></tbody></table>'+
    '<p>Rincian setiap kategori unit dicetak pada halaman terpisah sesudah halaman ringkasan ini, masih dalam satu Berita Acara yang sama.</p>';
  pages.push(intro+ring);
  sections.forEach(function(s){
    var head=bcHead(s.rows);
    var judul='<h3>LAMPIRAN '+esc(s.kat)+' · KATEGORI UNIT '+esc(s.sub)+'</h3><p class="sub">'+esc(BC_LBL[s.kat]||s.kat)+' · '+esc(s.sub)+' · '+n0(s.rows.length)+' transaksi · '+n0(s.total)+' liter</p>';
    var cur=judul, used=14;
    var np=function(){ pages.push(cur); cur=judul+'<p class="sub">(lanjutan)</p>'; used=14; };
    if(!s.rows.length){ cur+='<p>Tidak ada transaksi '+esc(s.kat)+' '+esc(s.sub)+' pada periode ini.</p>'; }
    else {
      cur+=head; used+=H_TH;
      s.rows.forEach(function(r,i){
        if(used+H_ROW>CAP){ cur+='</tbody></table>'; np(); cur+=head; used+=H_TH; }
        cur+='<tr><td>'+(i+1)+'</td><td>'+esc(r.c[1])+'</td><td class="l">'+esc(r.c[4])+'</td><td class="r">'+esc(r.c[5])+'</td><td class="r">'+esc(r.c[6])+'</td><td>'+esc(r.c[7])+'</td></tr>'; used+=H_ROW;
      });
      if(used+H_TOT>CAP){ cur+='</tbody></table>'; np(); cur+=head; used+=H_TH; }
      cur+='<tr class="tot"><td colspan="3">TOTAL '+esc(s.kat)+' '+esc(s.sub)+'</td><td class="r">'+n0(s.total)+'</td><td colspan="2"></td></tr></tbody></table>'; used+=H_TOT;
    }
    pages.push(cur); pages._used=used;
  });
  var sg=doc.sg||[], closing='<div class="close"><p>'+esc(doc.penutup)+'</p><div class="dt-r">'+esc(doc.kota||'Tanah Bumbu')+', '+baTgl(tg)+'</div>'+
    '<table class="sg"><tr><td>Dibuat Oleh,</td><td>Diketahui Oleh,</td><td>Disetujui Oleh,</td></tr><tr><td class="sp"></td><td class="sp"></td><td class="sp"></td></tr>'+
    '<tr>'+[0,1,2].map(function(i){return '<td><div class="nm">'+esc((sg[i]||[])[0]||'')+'</div></td>';}).join('')+'</tr><tr>'+[0,1,2].map(function(i){return '<td>'+esc((sg[i]||[])[1]||'')+'</td>';}).join('')+'</tr></table></div>';
  if((pages._used||0)+H_CLOSE>CAP) pages.push(closing); else pages[pages.length-1]+=closing;
  var last=(doc.edits||[])[doc.edits?doc.edits.length-1:0];
  var note=function(i){ return '<div class="nt"><span>PRINT-'+('00'+n).slice(-3)+(doc.rev?' · REV-'+doc.rev+(last?' ('+esc(last.pengganti)+', diketahui '+esc(last.gl)+')':''):'')+' · '+baKey(doc.from,'-')+' s/d '+baKey(doc.to,'-')+'</span><span>Hal '+(i+1)+'/'+pages.length+' · dicetak '+baTgl(now)+' '+p2(now.getHours())+':'+p2(now.getMinutes())+' · '+esc(S.user&&S.user.name||'')+'</span></div>'; };
  return '<!doctype html><html><head><meta charset="utf-8"><title>'+esc(doc.judul)+' '+esc(doc.nomor).replace(/\//g,'-')+'</title><style>'+
    '@page{size:A4 portrait;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0}body{font-family:Calibri,Carlito,"Segoe UI",Arial,sans-serif;font-size:11pt;color:#111;-webkit-print-color-adjust:exact;print-color-adjust:exact}'+
    '.pg{position:relative;width:210mm;height:296.5mm;overflow:hidden;background:#fff;page-break-after:always;break-after:page}.pg:last-child{page-break-after:auto;break-after:auto}'+
    '.hd{position:absolute;top:0;left:0;width:210mm;height:37mm;overflow:hidden}.hd img{width:210mm;height:37mm;object-fit:contain;object-position:top center;display:block}'+
    '.ft{position:absolute;bottom:0;left:0;width:210mm;height:31mm;overflow:hidden}.ft img{position:absolute;bottom:0;left:0;width:210mm;height:31mm;object-fit:contain;object-position:bottom center;display:block}'+
    '.bd{position:absolute;top:40mm;left:18mm;right:18mm;bottom:37mm}'+
    '.nt{position:absolute;bottom:32mm;left:18mm;right:18mm;font-size:7pt;color:#777;display:flex;justify-content:space-between}'+
    'h1{font-size:12pt;text-align:center;margin:0 auto;padding-bottom:3px;border-bottom:1.5px solid #111;display:table}h2{font-size:11pt;text-align:center;margin:6px 0 12px}'+
    'h3{font-size:11pt;margin:0 0 3px;color:#1F3B5E}p.sub{margin:0 0 5px;color:#444;font-size:10pt}'+
    '.meta{border-collapse:collapse}.meta td{padding:1px 0;font-weight:bold}.meta td:first-child{width:24mm}p{line-height:1.42;text-align:justify;margin:6px 0}p.in{text-indent:10mm}'+
    'table.dt thead{display:table-header-group}table.dt tr{break-inside:avoid;page-break-inside:avoid}.close{break-inside:avoid;page-break-inside:avoid}.close p{margin:3px 0}table.dt{width:100%;table-layout:fixed;border-collapse:collapse;font-size:9pt;margin:3px auto 5px}table.dt th{border:1px solid #333;padding:2px 2px;background:#1F3B5E;color:#fff;height:8mm;overflow:hidden}'+
    'table.dt td{border:1px solid #333;padding:0 3px;text-align:center;height:6.4mm;white-space:nowrap;overflow:hidden}table.dt td.r{text-align:right}table.dt td.l{text-align:left}'+
    'table.dt tr.tot td{font-weight:bold;background:#E8ECF1}'+
    '.sg{width:100%;border-collapse:collapse}.sg td{text-align:center;width:33%;vertical-align:top;padding:1px 0}.sg .sp{height:16mm}.sg .nm{border-bottom:1px solid #111;margin:0 8mm;padding-bottom:1px;font-weight:bold}'+
    '.dt-r{text-align:right;margin:6px 0 2px}'+
    '@media screen{body{background:#7d8590;padding:16px 0}.pg{margin:0 auto 16px;box-shadow:0 2px 12px rgba(0,0,0,.35)}}'+
    '</style></head><body>'+pages.map(function(c,i){ return '<div class="pg"><div class="hd"><img src="'+BA_LH.h+'"></div><div class="bd">'+c+'</div>'+note(i)+'<div class="ft"><img src="'+BA_LH.f+'"></div></div>'; }).join('')+'</body></html>';
}
