/* SLA Pengisian HD: ketercapaian pengisian HD/H5/SRT per shift per cluster,
   di bawah SLA Unit. Lokasi di-upload di card Upload (LOKASI HD), unit
   terisi otomatis dari input teman/APK + SS6. Laporan belum terisi per
   cluster tampil di dashboard, siap disalin buat grup. */
var SLAHD={tanggal:'',shift:1,data:null,manual:false,ofaCache:{},detailSeq:0,q:'',status:'SEMUA',lokasi:'SEMUA'};
var SLAHD_WARNA={Camar:'#dcfce7',Falcon:'#ffedd5',Elang:'#dbeafe',Muray:'#f3e8ff',Rajawali:'#ccfbf1',Nuri:'#fee2e2'};
function slahdApi(path,opt){ opt=opt||{};
  return fetch(path,{method:opt.method||'GET',headers:{'Content-Type':'application/json',Authorization:'Bearer '+S.token},
    body:opt.body?JSON.stringify(opt.body):undefined})
    .then(function(r){ return r.json().catch(function(){return {};}).then(function(j){
      if(!r.ok) throw new Error(j.error||('HTTP '+r.status)); return j; }); }); }
function slahdArr(v){ return Array.isArray(v)?v:[]; }
function slahdToday(){ var d=new Date(Date.now()+8*3600e3); return d.toISOString().slice(0,10); }
function pgSlaHd(){
  var el=$('#page'); if(!el) return;
  if(!SLAHD.manual||!SLAHD.tanggal) SLAHD.tanggal=slahdToday();
  el.innerHTML=pageH('SLA Pengisian HD','Ketercapaian pengisian per shift · HD/H5/SRT · klik unit untuk detail lengkap OFA','')+
    '<div id="slahdBody"><div class="empty">Memuat…</div></div>';
  slahdLoad();
}
function slahdLoad(){
  slahdApi('/api/sla-hd?tanggal='+encodeURIComponent(SLAHD.tanggal)+'&shift='+SLAHD.shift)
    .then(function(d){ if(S.page!=='fu-sla-hd') return; SLAHD.data=d; slahdRender(); })
    .catch(function(e){ var b=$('#slahdBody'); if(b) b.innerHTML='<div class="empty">Gagal memuat SLA Pengisian HD: '+esc(e.message)+'</div>'; });
}
function slahdChart(g0){
  var g=slahdArr(g0);
  var W=640,H=220,pad=34,max=1;
  g.forEach(function(x){ if(x.terisi>max) max=x.terisi; });
  if(!g.length) return '<div class="empty">Belum ada data grafik</div>';
  var bw=(W-pad*2)/g.length, pts=[];
  var bars=g.map(function(x,i){
    var h=Math.round((H-70)*x.terisi/max), bx=pad+i*bw+bw*0.18, by=H-34-h;
    pts.push((pad+i*bw+bw/2)+','+(H-34-Math.round((H-70)*x.persen/100)));
    return '<rect x="'+bx+'" y="'+by+'" width="'+(bw*0.64)+'" height="'+h+'" rx="6" fill="'+(i===g.length-1?'#c2410c':'#f97316')+'"/>'+
      '<text x="'+(pad+i*bw+bw/2)+'" y="'+(by-6)+'" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">'+x.terisi+'</text>'+
      '<text x="'+(pad+i*bw+bw/2)+'" y="'+(H-12)+'" text-anchor="middle" font-size="11" fill="currentColor" opacity=".65">'+x.tanggal.slice(8,10)+' '+['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'][+x.tanggal.slice(5,7)-1]+'</text>';
  }).join('');
  var dots=g.map(function(x,i){
    return '<circle cx="'+(pad+i*bw+bw/2)+'" cy="'+(H-34-Math.round((H-70)*x.persen/100))+'" r="4" fill="#2563eb"/>'+
      '<text x="'+(pad+i*bw+bw/2)+'" y="'+(H-46-Math.round((H-70)*x.persen/100))+'" text-anchor="middle" font-size="11" font-weight="700" fill="#2563eb">'+x.persen+'%</text>';
  }).join('');
  return '<svg viewBox="0 0 '+W+' '+H+'" style="width:100%;height:auto" role="img" aria-label="Grafik total pengisian tiap hari">'+
    '<line x1="'+pad+'" y1="'+(H-34)+'" x2="'+(W-pad)+'" y2="'+(H-34)+'" stroke="currentColor" opacity=".25"/>'+bars+
    '<polyline points="'+pts.join(' ')+'" fill="none" stroke="#2563eb" stroke-width="2.5"/>'+dots+'</svg>';
}


function slahdUnitBtn(unit,inner){
  return '<button type="button" data-slahd-unit="'+esc(unit)+'" title="Detail lengkap '+esc(unit)+
    ' (OFA + master + pengisian + breakdown)" style="border:0;background:none;padding:0;font:inherit;'+
    'font-weight:700;color:inherit;cursor:pointer;text-align:left">'+(inner||esc(unit))+'</button>';
}
function slahdNormJs(v){ return String(v==null?'':v).toUpperCase().replace(/[\s\-_./]/g,''); }
function slahdDl(rows){
  return '<dl style="display:grid;grid-template-columns:auto 1fr;gap:4px 14px;margin:0;font-size:13.5px">'+
    rows.filter(function(r){return r[1]!=null&&r[1]!=='';}).map(function(r){
      return '<dt style="color:var(--muted)">'+esc(r[0])+'</dt><dd style="margin:0;overflow-wrap:anywhere">'+r[1]+'</dd>';
    }).join('')+'</dl>';
}
function slahdSeksi(judul,isi){
  return '<div style="border:1px solid var(--line-2);border-radius:12px;padding:12px 14px;height:100%;box-sizing:border-box">'+
    '<h4 style="margin:0 0 10px">'+esc(judul)+'</h4>'+isi+'</div>';
}
function slahdDetailTutup(){ var m=$('#slahdModal'); if(m) m.remove(); document.removeEventListener('keydown',slahdDetailEsc); }
function slahdDetailEsc(e){ if(e.key==='Escape') slahdDetailTutup(); }
function slahdDetailOpen(unit){
  slahdDetailTutup();
  var ov=document.createElement('div'); ov.id='slahdModal';
  ov.setAttribute('role','dialog'); ov.setAttribute('aria-modal','true'); ov.setAttribute('aria-label','Detail unit '+unit);
  ov.style.cssText='position:fixed;inset:0;z-index:120;background:rgba(15,23,42,.55);display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:18px 12px';
  ov.innerHTML='<div style="background:var(--card);color:var(--ink);border-radius:16px;max-width:860px;width:100%;padding:18px;box-shadow:var(--sh-2)">'+
    '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px">'+
    '<h3 style="margin:0">Detail Unit '+esc(unit)+'</h3>'+
    '<button type="button" id="slahdDetailX" aria-label="Tutup detail" style="border:0;background:none;font-size:24px;cursor:pointer;color:inherit;line-height:1">&times;</button></div>'+
    '<div id="slahdDetailBody"><div class="empty">Memuat detail OFA + master + pengisian + breakdown…</div></div></div>';
  document.body.appendChild(ov);
  ov.onclick=function(e){ if(e.target===ov) slahdDetailTutup(); };
  $('#slahdDetailX').onclick=slahdDetailTutup;
  document.addEventListener('keydown',slahdDetailEsc);
  var tgl=(SLAHD.data&&SLAHD.data.tanggal)||SLAHD.tanggal, sh=(SLAHD.data&&SLAHD.data.shift)||SLAHD.shift;
  var seq=++SLAHD.detailSeq;
  // Detail master/pengisian/breakdown tampil duluan; OFA menyusul mengisi
  // card Fuel/Fleet, tidak menahan seluruh modal. OFA diambil satu unit saja
  // (?kode=), bukan 734 unit, dan di-cache 15 detik untuk klik ulang.
  var ambilOfa=function(codes){
    var kunci=codes.map(slahdNormJs).sort().join(',');
    var c=SLAHD.ofaCache[kunci];
    if(c&&Date.now()-c.at<15e3) return Promise.resolve(c.hasil);
    return slahdApi('/api/ofa/unit?kode='+encodeURIComponent(codes.join(','))).then(function(d){
      var set={}; codes.forEach(function(x){set[slahdNormJs(x)]=1;});
      var hasil={ofa:slahdArr(d.unit).filter(function(u){return set[slahdNormJs(u.unit)];})[0]||null,umur:d.umur};
      SLAHD.ofaCache[kunci]={at:Date.now(),hasil:hasil};
      return hasil;
    }).catch(function(e){return {err:e.message};});
  };
  var pDetail=slahdApi('/api/sla-hd/detail?unit='+encodeURIComponent(unit)+'&tanggal='+encodeURIComponent(tgl)+'&shift='+sh)
    .then(function(d){return {d:d};}).catch(function(e){return {err:e.message};});
  var pOfa=ambilOfa([unit]);
  pDetail.then(function(detHasil){
    if(seq!==SLAHD.detailSeq) return;
    var body=$('#slahdDetailBody'); if(!body) return;
    var det=detHasil.d;
    if(!det){ slahdDetailRender(body,unit,null,null,[detHasil,{}]); return; }
    slahdDetailRender(body,unit,det,null,[detHasil,{memuat:true}]);
    pOfa.then(function(ofaHasil){
      if(seq!==SLAHD.detailSeq||!$('#slahdDetailBody')) return;
      var ofa=ofaHasil.ofa;
      // kode master/alias bisa beda dari kode klik: cocokkan ulang, tetap satu unit
      if(!ofa&&!ofaHasil.err&&(det.unit!==unit||slahdArr(det.alias).length)){
        return ambilOfa([unit,det.unit].concat(det.alias||[])).then(function(h2){
          if(seq!==SLAHD.detailSeq||!$('#slahdDetailBody')) return;
          slahdDetailRender($('#slahdDetailBody'),unit,det,h2.ofa||null,[detHasil,h2]);
        });
      }
      slahdDetailRender($('#slahdDetailBody'),unit,det,ofa||null,[detHasil,ofaHasil]);
    });
  });
}

function slahdPager(id,total,page){
  var pages=Math.max(1,Math.ceil(total/3));
  if(total<=3) return '';
  var dis=function(b){return b?' disabled style="opacity:.45;cursor:default"':'';};
  return '<div style="display:flex;align-items:center;gap:8px;justify-content:flex-end;margin-top:8px;flex-wrap:wrap">'+
    '<span class="mu">Showing '+(page*3+1)+' to '+Math.min(total,page*3+3)+' of '+total+' entries</span>'+
    '<button type="button" class="btn ghost" data-slahd-page="'+id+':prev"'+dis(page<=0)+'>Previous</button>'+
    '<span style="border:1px solid var(--line-2);border-radius:8px;padding:4px 10px"><b>'+(page+1)+'</b> / '+pages+'</span>'+
    '<button type="button" class="btn ghost" data-slahd-page="'+id+':next"'+dis(page>=pages-1)+'>Next</button></div>';
}
function slahdPageBind(body,det,ofa,hasil){
  body.querySelectorAll('[data-slahd-page]').forEach(function(btn){
    btn.onclick=function(){
      var parts=btn.getAttribute('data-slahd-page').split(':'), key=parts[0], dir=parts[1];
      var total=key==='isi'?slahdArr(det.pengisian&&det.pengisian.terakhir).length:slahdArr(det.breakdown&&det.breakdown.riwayat).length;
      var pages=Math.max(1,Math.ceil(total/3));
      body._slahdPages=body._slahdPages||{isi:0,bd:0};
      body._slahdPages[key]=Math.max(0,Math.min(pages-1,(body._slahdPages[key]||0)+(dir==='next'?1:-1)));
      slahdDetailRender(body,det.unit,det,ofa,hasil);
    };
  });
}
function slahdDetailRender(body,unit,det,ofa,hasil){
  if(!det){ body.innerHTML='<div class="empty">Detail gagal dimuat: '+esc(hasil[0].err||'tidak dikenal')+'</div>'; return; }
  var fb=det.fuelBackup||{}, bbm=ofa&&ofa.bbm, fuelOfa=bbm&&bbm.fuel!=null;
  var fmtT=function(v){ return v?esc(String(v).slice(0,16).replace('T',' ')):'-'; };
  var fuelHtml=hasil[1].memuat
    ? '<div class="mu">Memuat fuel OFA…</div>'+(fb.sisaPersen!=null?'<div class="note" style="margin-top:8px">Backup perbandingan + HM: '+fb.sisaPersen+'% · ±'+n0(fb.sisa)+' L (estimasi)</div>':'')
    : fuelOfa
    ? slahdDl([['Fuel OFA','<b>'+n0(bbm.fuel)+'%</b>'],
        ['Baterai OFA',bbm.baterai!=null?n0(bbm.baterai)+'%':null],
        ['Laju fuel OFA',bbm.laju!=null?esc(String(bbm.laju).replace('.',',')):null],
        ['Update fuel OFA',fmtT(bbm.waktu)],
        ['Backup perbandingan + HM',fb.sisaPersen!=null?fb.sisaPersen+'% · ±'+n0(fb.sisa)+' L (estimasi)':null]])
    : '<div class="note" style="margin:0 0 10px">Fuel OFA tidak ada untuk unit ini'+
      (hasil[1].err?' ('+esc(hasil[1].err)+')':'')+
      ' — memakai <b>backup perbandingan pengisian SS6 + HM</b> seperti sebelumnya.</div>'+
      slahdDl([['Estimasi sisa fuel',fb.sisaPersen!=null?'<b>'+fb.sisaPersen+'%</b> · ±'+n0(fb.sisa)+' L dari '+n0(fb.kapasitas)+' L':'belum bisa dihitung (data HM/pengisian kurang)'],
        ['Status estimasi',esc(fb.status||'-')],
        ['Liter / HM',fb.literPerHm!=null?String(fb.literPerHm).replace('.',','):null],
        ['HM terakhir',fb.hmTerakhir!=null?n0(fb.hmTerakhir):null],
        ['Ketahanan',fb.ketahananJam!=null?'±'+n0(fb.ketahananJam)+' jam':null],
        ['Perkiraan habis',fb.habis?fdate(fb.habis.tanggal)+' · Shift '+fb.habis.shift:null],
        ['Baterai OFA',bbm&&bbm.baterai!=null?n0(bbm.baterai)+'%':null]]);
  var fleetHtml=hasil[1].memuat
    ? '<div class="mu">Memuat fleet &amp; lokasi OFA…</div>'
    : ofa
    ? slahdDl([['Status OFA','<b>'+esc(ofa.status||'-')+'</b>'+(ofa.rincian?' · '+esc(ofa.rincian):'')+' ('+esc(ofa.kelompok||'-')+')'],
        ['Jenis / model OFA',esc([ofa.jenis,ofa.model].filter(Boolean).join(' · ')||'-')],
        ['Lokasi OFA',esc(ofa.lokasi||'Di jalan / luar area')],
        ['Koordinat',ofa.lat!=null?esc(ofa.lat+', '+ofa.lng):'GPS belum dapat posisi'],
        ['Kecepatan',ofa.kecepatan!=null?n0(ofa.kecepatan)+' km/jam':null],
        ['Arah',ofa.arah!=null?n0(ofa.arah)+'°':null],
        ['Update terakhir OFA',fmtT(ofa.waktu)+(ofa.segar?' · segar':' · tidak segar')]])
    : '<div class="note" style="margin:0">Unit tidak ditemukan di OFA'+
      (hasil[1].err?' ('+esc(hasil[1].err)+')':'')+
      '. Lokasi/status memakai snapshot upload + Master Unit di bawah.</div>';
  var m=det.master;
  var masterHtml=slahdDl([
    ['Master Unit',m?esc(m.kode)+(m.aktif?' · aktif':' · nonaktif'):'tidak ada di Master Unit'],
    ['Jenis / tipe',m?esc(m.jenis+' · '+m.tipe):null],
    ['Owner / kategori',m?esc(m.owner+' · '+m.kategori):null],
    ['Alias',slahdArr(det.alias).length?esc(det.alias.join(', ')):null],
    ['Snapshot RFU/BD',det.snapshot?esc(det.snapshot.status+' · '+det.snapshot.lokasi):null]]);
  var pg=det.pengisian||{};
  body._slahdPages=body._slahdPages||{isi:0,bd:0};
  var isiAll=slahdArr(pg.terakhir);
  body._slahdPages.isi=Math.max(0,Math.min(Math.max(0,Math.ceil(isiAll.length/3)-1),body._slahdPages.isi||0));
  var isiRows=isiAll.slice(body._slahdPages.isi*3,body._slahdPages.isi*3+3).map(function(t){
    return '<tr><td>'+fdate(t.tanggal)+' S'+esc(t.shift)+(t.jam?'<br><span class="mu">'+esc(String(t.jam).slice(0,5))+'</span>':'')+'</td>'+
      '<td>'+n0(t.liter)+' L</td><td>'+(t.hm!=null?n0(t.hm):'-')+'</td>'+
      '<td>'+esc(t.ft||'-')+'</td><td>'+esc(t.lokasi||'-')+'</td></tr>'; }).join('');
  var isiHtml=slahdDl([['Pengisian 62 hari',n0(pg.transaksi62)+' trx · '+n0(pg.liter62)+' L'],
      ['Shift ini',pg.terisiShift?'Sudah terisi':'Belum terisi']])+
    (isiRows?'<div class="tbl-wrap" style="margin-top:10px"><table class="dense"><thead><tr><th>Tanggal</th><th>Liter</th><th>HM</th><th>FT</th><th>Lokasi</th></tr></thead><tbody>'+isiRows+'</tbody></table></div>'+slahdPager('isi',isiAll.length,body._slahdPages.isi)
      :'<div class="mu" style="margin-top:8px">Belum ada pengisian SS6 62 hari.</div>');
  var bd=det.breakdown||{};
  var bdAll=slahdArr(bd.riwayat);
  body._slahdPages.bd=Math.max(0,Math.min(Math.max(0,Math.ceil(bdAll.length/3)-1),body._slahdPages.bd||0));
  var bdRows=bdAll.slice(body._slahdPages.bd*3,body._slahdPages.bd*3+3).map(function(x){
    return '<tr><td>'+fmtT(x.breakdown)+'</td><td>'+esc(x.kategori)+'<br><span class="mu">'+esc(x.problem)+'</span></td>'+
      '<td>'+esc(x.status)+(x.service?' · service':'')+'</td><td>'+esc(x.lokasi)+'</td>'+
      '<td>'+fmtT(x.rfu)+'</td><td>'+String(x.downtimeJam).replace('.',',')+' jam</td></tr>'; }).join('');
  var bdHtml=slahdDl([['Breakdown 62 hari',n0(bd.kejadian62)+' kejadian · '+n0(bd.service62)+' service'],
      ['Downtime 62 hari',String(bd.downtimeJam62||0).replace('.',',')+' jam'],
      ['BD uptime 62 hari',bd.uptime62!=null?String(bd.uptime62).replace('.',',')+'%':'belum ada data breakdown'],
      ['Status terakhir',bd.statusTerakhir?esc(bd.statusTerakhir):null],
      ['RFU terakhir',fmtT(bd.rfuTerakhir)],['BD terakhir',fmtT(bd.bdTerakhir)],
      ['Service terakhir',fmtT(bd.serviceTerakhir)],
      ['Sumber',bd.sumber?esc(bd.sumber):null]])+
    (bdRows?'<div class="tbl-wrap" style="margin-top:10px"><table class="dense"><thead><tr><th>Breakdown</th><th>Kategori / Problem</th><th>Status</th><th>Lokasi</th><th>RFU</th><th>Downtime</th></tr></thead><tbody>'+bdRows+'</tbody></table></div>'+slahdPager('bd',bdAll.length,body._slahdPages.bd)
      :'<div class="mu" style="margin-top:8px">Tidak ada breakdown/service 62 hari.</div>');
  body.innerHTML=
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr));gap:12px;align-items:stretch">'+
    slahdSeksi('Fuel — OFA / Backup Perbandingan + HM',fuelHtml)+
    slahdSeksi('Fleet & Lokasi — OFA',fleetHtml)+
    slahdSeksi('Master Unit & Snapshot',masterHtml)+
    slahdSeksi('Pengisian SS6 — 62 Hari Terakhir',isiHtml)+
    '<div style="grid-column:1/-1">'+slahdSeksi('Breakdown / Service / RFU / BD Uptime — 62 Hari Terakhir',bdHtml)+'</div></div>';
  slahdPageBind(body,det,ofa,hasil);
}
function slahdFilterAktif(){ return !!(SLAHD.q||SLAHD.status!=='SEMUA'||SLAHD.lokasi!=='SEMUA'); }
function slahdCocok(k,lokasi,jenis){
  var st=jenis==='BD'?'BD':String(k.status||'BELUM');
  if(SLAHD.lokasi!=='SEMUA'&&String(lokasi||k.cluster||k.lokasi||'')!==SLAHD.lokasi) return false;
  if(SLAHD.status!=='SEMUA'){
    if(SLAHD.status==='BELUM'){ if(jenis==='BD') return false; }
    else if(st!==SLAHD.status) return false;
  }
  if(!SLAHD.q) return true;
  var hay=slahdNormJs([k.unit,lokasi,k.cluster,k.lokasi,st].join(' '));
  return hay.indexOf(slahdNormJs(SLAHD.q))>=0;
}
function slahdRender(){
  var d=SLAHD.data, b=$('#slahdBody'); if(!d||!b) return;
  var lokasiList=[]; (Array.isArray(d.lokasiDetail)?d.lokasiDetail:slahdArr(d.clusters)).forEach(function(c){ if(c.nama&&lokasiList.indexOf(c.nama)<0) lokasiList.push(c.nama); });
  slahdArr(d.bd).forEach(function(k){ if(k.lokasi&&lokasiList.indexOf(k.lokasi)<0) lokasiList.push(k.lokasi); });
  if(SLAHD.lokasi!=='SEMUA'&&lokasiList.indexOf(SLAHD.lokasi)<0) SLAHD.lokasi='SEMUA';
  var statusOpts=[['SEMUA','Semua status'],['BELUM','Belum terisi'],['KRITIS','Kritis'],['WASPADA','Waspada'],['CEK DATA','Cek data'],['AMAN','Aman'],['BD','BD']].map(function(o){
    return '<option value="'+o[0]+'"'+(SLAHD.status===o[0]?' selected':'')+'>'+o[1]+'</option>'; }).join('');
  var lokasiOpts='<option value="SEMUA">Semua lokasi</option>'+lokasiList.map(function(n){
    return '<option value="'+esc(n)+'"'+(SLAHD.lokasi===n?' selected':'')+'>'+esc(n)+'</option>'; }).join('');
  var tools='<div class="tools" style="display:flex;gap:8px;flex-wrap:wrap;align-items:end;margin-bottom:12px">'+
    '<label>Tanggal <input type="date" id="slahdTgl" value="'+d.tanggal+'"></label>'+
    '<label>Shift <select id="slahdShift"><option value="1"'+(d.shift===1?' selected':'')+'>Shift 1</option>'+
    '<option value="2"'+(d.shift===2?' selected':'')+'>Shift 2</option></select></label>'+
    '<label>Search <input type="search" id="slahdSearch" placeholder="Unit / lokasi / status" value="'+esc(SLAHD.q)+'" style="min-width:190px"></label>'+
    '<label>Filter status <select id="slahdFilterStatus">'+statusOpts+'</select></label>'+
    '<label>Filter lokasi <select id="slahdFilterLokasi">'+lokasiOpts+'</select></label>'+
    (slahdFilterAktif()?'<button type="button" class="btn ghost" id="slahdFilterReset">Reset filter</button>':'')+
    '<span class="sp"></span><button type="button" class="btn" id="slahdSalin">Salin Laporan Grup</button></div>'+
    (slahdFilterAktif()?'<div class="note" style="margin-bottom:12px">Filter/search aktif: daftar unit di bawah disaring. KPI dan Salin Laporan Grup tetap memakai semua data.</div>':'');
  var lt=d.lokasiTerakhir, adaBaru=lt&&(lt.tanggal>d.tanggal||(lt.tanggal===d.tanggal&&lt.shift>d.shift))&&
    (!d.lokasi||lt.tanggal>d.lokasi.tanggal||(lt.tanggal===d.lokasi.tanggal&&lt.shift>d.lokasi.shift));
  var baruHtml=adaBaru?'<div class="note" style="margin-bottom:12px">Upload lokasi terakhir ada di '+fdate(lt.tanggal)+' Shift '+lt.shift+
    ' ('+n0(lt.unit)+' unit), sesudah tanggal yang sedang dibuka. '+
    '<button type="button" class="btn ghost" id="slahdLihatBaru">Lihat upload terakhir</button></div>':'';
  if(!d.total){
    b.innerHTML=tools+baruHtml+'<div class="card"><div class="empty">'+
      (adaBaru?'Untuk '+fdate(d.tanggal)+' Shift '+d.shift+' belum ada lokasi. Upload terakhirnya di tanggal di atas.':
      'Lokasi HD belum diupload. Upload di menu <b>Upload Data</b>, card <b>UPLOAD SLA HD</b> '+
      '(template 2 sheet RFU / BD, copas LIST UNIT per lokasi), lalu dashboard ini terisi otomatis dari input teman-teman.')+
      '</div></div>';
    slahdBind(); return;
  }
  var clusterBars=slahdArr(d.clusters).filter(function(c){ return SLAHD.lokasi==='SEMUA'||c.nama===SLAHD.lokasi; }).map(function(c){
    var warna=c.persen>=45?'#16a34a':c.persen>=33?'#f97316':'#dc2626';
    return '<div style="margin-bottom:12px"><div style="display:flex;justify-content:space-between;gap:8px"><b>'+esc(c.nama)+'</b>'+
      '<span class="mu">'+c.sudah+'/'+c.total+' · <b>'+c.persen+'%</b></span></div>'+
      '<div style="height:10px;border-radius:99px;background:rgba(100,116,139,.25);overflow:hidden;margin-top:4px">'+
      '<div style="height:100%;width:'+c.persen+'%;background:'+warna+';border-radius:99px"></div></div></div>';
  }).join('')||'<div class="empty">Tidak ada lokasi sesuai filter</div>';
  var kritisList=slahdArr(d.kritis).filter(function(k){ return slahdCocok(k,k.cluster); });
  var kritisRows=kritisList.map(function(k){
    var cls=k.status==='KRITIS'?'bad':k.status==='WASPADA'||k.status==='CEK DATA'?'warn':'ok';
    return '<tr><td>'+slahdUnitBtn(k.unit)+'</td><td>'+esc(k.cluster)+'</td>'+
      '<td>'+(k.terakhirIsi?fdate(k.terakhirIsi.tanggal)+' · Shift '+esc(k.terakhirIsi.shift):'-')+'</td>'+
      '<td>'+(k.terakhirIsi?n0(k.terakhirIsi.liter)+' L':'-')+'</td>'+
      '<td>'+(k.literPerHm==null?'-':String(k.literPerHm).replace('.',','))+'</td>'+
      '<td>'+(k.sisa==null?'-':n0(k.sisa)+' L · '+k.sisaPersen+'%')+'</td>'+
      '<td>'+(k.ketahananJam==null?'-':'±'+n0(k.ketahananJam)+' jam')+'</td>'+
      '<td>'+(k.habis?fdate(k.habis.tanggal)+' · Shift '+k.habis.shift:'-')+'</td>'+
      '<td><span class="bq '+cls+'">'+k.status+'</span></td></tr>';
  }).join('');
  var sisaCell=function(k){
    if(k.sisaPersen==null) return '-';
    var warna=k.sisaPersen<20?'#dc2626':k.sisaPersen<=40?'#f59e0b':'#16a34a';
    return '<div style="height:7px;background:rgba(100,116,139,.25);border-radius:99px;overflow:hidden;min-width:70px">'+
      '<div style="height:100%;width:'+k.sisaPersen+'%;background:'+warna+'"></div></div>'+
      '<b>'+k.sisaPersen+'%</b> · ±'+n0(k.sisa)+' L'; };
  var statusChip=function(st){ return '<span class="bq '+(st==='KRITIS'?'bad':st==='AMAN'?'ok':'warn')+'">'+esc(st)+'</span>'; };
  var detailRows=function(list){
    list=slahdArr(list);
    return list.length?list.map(function(k){
      return '<tr><td>'+slahdUnitBtn(k.unit)+'<br>'+statusChip(k.status)+'</td>'+
        '<td>'+(k.terakhirIsi?fdate(k.terakhirIsi.tanggal)+'<br>Shift '+esc(k.terakhirIsi.shift):'Belum ada data')+'</td>'+
        '<td>'+(k.terakhirIsi?n0(k.terakhirIsi.liter)+' L':'-')+'</td>'+
        '<td>'+sisaCell(k)+'</td>'+
        '<td>'+(k.ketahananJam==null?'-':'±'+n0(k.ketahananJam)+' jam')+
        (k.habis?'<br><span class="mu">habis '+fdate(k.habis.tanggal)+' S'+k.habis.shift+'</span>':'')+'</td></tr>';
    }).join(''):'<tr><td class="empty" colspan="5">Semua sudah terisi</td></tr>'; };
  var laporan=(Array.isArray(d.lokasiDetail)?d.lokasiDetail:slahdArr(d.clusters)).map(function(c){
    var list=slahdArr(c.belumDetail).filter(function(k){ return slahdCocok(k,c.nama); });
    if(slahdFilterAktif()&&!list.length) return '';
    return '<div class="card" style="padding:0;overflow:hidden">'+
      '<div style="background:#17365d;color:#fff;padding:10px 14px;display:flex;justify-content:space-between;align-items:center">'+
      '<b style="letter-spacing:.04em">'+esc(String(c.nama).toUpperCase())+'</b><span class="bq" style="background:#f2c200;color:#111">'+(slahdFilterAktif()?list.length+' tampil':c.belum+' belum')+'</span></div>'+
      '<div class="tbl-wrap"><table class="dense"><thead><tr><th>Unit</th><th>Terakhir Isi</th><th>Liter</th><th>Estimasi Sisa</th><th>Ketahanan</th></tr></thead><tbody>'+
      detailRows(list)+'</tbody></table></div></div>';
  }).join('')||'<div class="card"><div class="empty">Tidak ada unit sesuai filter/search</div></div>';
  /* Card lokasi kode unit saja (mockup Joseph 2026-12-29): tambahan di
     bawah card lama, enam lokasi rapih, isi cuma kode unit belum terisi
     + titik warna status. Breakdown terpisah: nama unit + lokasi. */
  var namaLokasi=function(n){ return String(n||'').toLowerCase().replace(/(^|\s)([a-z]+)/g,function(_,sp,w){
    return sp+(/^(hd|fmc)$/.test(w)?w.toUpperCase():w.charAt(0).toUpperCase()+w.slice(1)); }); };
  var titikWarna={KRITIS:'#dc2626',WASPADA:'#ea580c','CEK DATA':'#ca8a04',AMAN:'#16a34a'};
  var cardLokasi='<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px;margin-bottom:14px">'+
    (Array.isArray(d.lokasiDetail)?d.lokasiDetail:slahdArr(d.clusters)).map(function(c){
      var chipsList=slahdArr(c.belumDetail).filter(function(k){ return slahdCocok(k,c.nama); });
      var chips=chipsList.map(function(k){
        return '<button type="button" data-slahd-unit="'+esc(k.unit)+'" title="Detail lengkap '+esc(k.unit)+' · '+esc(k.status||'')+'" style="display:inline-flex;background:transparent;color:inherit;font:inherit;cursor:pointer;align-items:center;gap:7px;border:1px solid rgba(100,116,139,.45);'+
          'border-radius:9px;padding:7px 11px;font-weight:700"><span style="width:10px;height:10px;border-radius:50%;background:'+
          (titikWarna[k.status]||'#94a3b8')+'"></span>'+esc(k.unit)+'</button>';
      }).join('');
      if(!chips&&!slahdFilterAktif()&&slahdArr(c.belumUnits).length) chips=slahdArr(c.belumUnits).map(function(u){
        return '<button type="button" data-slahd-unit="'+esc(u)+'" title="Detail lengkap '+esc(u)+'" style="display:inline-flex;background:transparent;color:inherit;font:inherit;cursor:pointer;align-items:center;gap:7px;border:1px solid rgba(100,116,139,.45);'+
          'border-radius:9px;padding:7px 11px;font-weight:700"><span style="width:10px;height:10px;border-radius:50%;background:#94a3b8"></span>'+esc(u)+'</span>';
      }).join('');
      if(slahdFilterAktif()&&!chips) return '';
      return '<div class="card" style="padding:0;overflow:hidden">'+
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:12px 16px;background:rgba(100,116,139,.08)">'+
        '<b style="font-size:16px">'+esc(namaLokasi(c.nama))+'</b>'+
        '<span class="bq" style="background:'+(c.belum?'#fef2f2':'#f0fdf4')+';color:'+(c.belum?'#b91c1c':'#15803d')+
        ';border:1px solid '+(c.belum?'#fecaca':'#bbf7d0')+'">'+n0(slahdFilterAktif()?chipsList.length:c.belum)+' unit</span></div>'+
        '<div style="display:flex;flex-wrap:wrap;gap:8px;padding:14px 16px;align-content:flex-start">'+
        (chips||'<span class="mu">Semua sudah terisi</span>')+'</div></div>';
    }).join('')+'</div>';
  var bdList=slahdArr(d.bd).filter(function(k){ return slahdCocok(k,k.lokasi,'BD'); });
  var breakdownCard=bdList.length?
    '<div class="card" style="background:#fffbeb;border:1px solid #fde68a;margin-bottom:14px">'+
    '<h3 style="margin:0 0 12px;color:#92400e">Breakdown — nama unit + lokasi</h3>'+
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px">'+
    bdList.map(function(k){ return '<div style="background:#fff;border:1px solid #fde68a;border-radius:10px;padding:10px 14px">'+
      '<span style="color:#b91c1c;font-size:16px">'+slahdUnitBtn(k.unit)+'</span><br><span class="mu">'+esc(namaLokasi(k.lokasi||'-'))+'</span></div>'; }).join('')+
    '</div></div>':'';
  var bdHtml=bdList.length?
    '<div style="margin:18px 0 10px"><h3 style="margin:0">BD — Tidak Dihitung SLA ('+n0(d.bdTotal)+' unit)</h3></div>'+
    '<div class="card tc"><div class="tbl-wrap"><table class="dense"><thead><tr><th>Unit</th><th>Lokasi Unit</th><th>Terakhir Isi</th><th>Liter Terakhir</th><th>Estimasi Sisa</th></tr></thead><tbody>'+
    bdList.map(function(k){ return '<tr><td>'+slahdUnitBtn(k.unit)+'</td><td>'+esc(k.lokasi||'-')+'</td>'+
      '<td>'+(k.terakhirIsi?fdate(k.terakhirIsi.tanggal)+' · Shift '+esc(k.terakhirIsi.shift):'Belum ada data')+'</td>'+
      '<td>'+(k.terakhirIsi?n0(k.terakhirIsi.liter)+' L':'-')+'</td><td>'+sisaCell(k)+'</td></tr>'; }).join('')+
    '</tbody></table></div></div>':'';
  b.innerHTML=tools+baruHtml+
    (d.lokasi&&(d.lokasi.tanggal!==d.tanggal||d.lokasi.shift!==d.shift)
      ? '<div class="note" style="margin-bottom:12px">Lokasi memakai upload terakhir '+fdate(d.lokasi.tanggal)+' Shift '+d.lokasi.shift+' ('+n0(d.lokasi.unit)+' unit).</div>':'')+
    '<div class="kpis k4">'+
    kpiU('Unit Tidak Isi',d.persenTidakIsi+'%','',n0(d.belum)+' dari '+n0(d.total)+' unit',d.persenTidakIsi>50?'bad':'warn')+
    kpiU('Sudah Terisi',d.persenTerisi+'%','',n0(d.sudah)+' unit','ok')+
    kpiU('Total Unit RFU',n0(d.total),'',d.bdTotal?('+ '+n0(d.bdTotal)+' BD tidak dihitung SLA'):'semua lokasi')+
    kpiU('Unit Kritis',n0(d.unitKritis),'','estimasi mati terdekat',d.unitKritis?'bad':'ok')+'</div>'+
    cardLokasi+breakdownCard+
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:14px;margin-bottom:14px">'+
    '<div class="card tc">'+tcHead('Grafik Total Pengisian Tiap Hari','unit terisi per hari · garis = ketercapaian (%)','')+slahdChart(d.grafik)+'</div>'+
    '<div class="card tc">'+tcHead(d.formatBaru?'Achievement per Lokasi':'Achievement per Cluster','Shift '+d.shift+' · sudah terisi / total unit','')+
    '<div style="padding:4px 2px">'+clusterBars+'</div></div></div>'+
    '<div class="card tc">'+tcHead('Unit Kritis — Estimasi Mati Terdekat','estimasi dari kapasitas tangki 1.130 liter dan pemakaian liter per HM','')+
    '<div class="tbl-wrap"><table class="dense"><thead><tr><th>Unit</th><th>Lokasi</th><th>Terakhir Isi</th><th>Liter Terakhir</th><th>Liter / HM</th><th>Sisa Est.</th><th>Ketahanan</th><th>Habis</th><th>Status</th></tr></thead><tbody>'+
    (kritisRows||'<tr><td class="empty" colspan="9">'+(slahdFilterAktif()?'Tidak ada unit kritis sesuai filter/search':'Semua unit sudah terisi shift ini')+'</td></tr>')+'</tbody></table></div></div>'+
    '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin:18px 0 10px">'+
    '<div><h3 style="margin:0">Laporan HD / H5 / SRT Belum Terisi per Lokasi</h3>'+
    '<small class="mu">Shift '+d.shift+' · acuan pengisian shift berikutnya · siap kirim grup</small></div>'+
    '<span class="bq" style="background:#17365d;color:#fff;padding:8px 14px">TOTAL BELUM '+n0(d.belum)+' UNIT</span></div>'+
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:14px">'+laporan+'</div>'+bdHtml+
    '<div class="note" style="margin-top:14px">Catatan: unit di atas belum terinput refueling pada Shift '+d.shift+'. Mohon menjadi acuan pengisian shift berikutnya. Terima kasih.</div>';
  slahdBind();
}
function slahdBind(){
  var t=$('#slahdTgl'), s=$('#slahdShift'), c=$('#slahdSalin');
  if(t) t.onchange=function(){ SLAHD.manual=true; SLAHD.tanggal=this.value; slahdLoad(); };
  if(s) s.onchange=function(){ SLAHD.manual=true; SLAHD.shift=Number(this.value); slahdLoad(); };
  var q=$('#slahdSearch');
  if(q) q.oninput=function(){ SLAHD.q=this.value; var pos=this.selectionStart; slahdRender();
    var nq=$('#slahdSearch'); if(nq){ nq.focus(); try{ nq.setSelectionRange(pos,pos); }catch(e){} } };
  var fs=$('#slahdFilterStatus'); if(fs) fs.onchange=function(){ SLAHD.status=this.value; slahdRender(); };
  var fl=$('#slahdFilterLokasi'); if(fl) fl.onchange=function(){ SLAHD.lokasi=this.value; slahdRender(); };
  var fr=$('#slahdFilterReset'); if(fr) fr.onclick=function(){ SLAHD.q=''; SLAHD.status='SEMUA'; SLAHD.lokasi='SEMUA'; slahdRender(); };
  var body=$('#slahdBody');
  if(body) body.onclick=function(e){ var b=e.target.closest('[data-slahd-unit]');
    if(b) slahdDetailOpen(b.getAttribute('data-slahd-unit')); };
  var lb=$('#slahdLihatBaru');
  if(lb) lb.onclick=function(){ var lt=SLAHD.data&&SLAHD.data.lokasiTerakhir; if(!lt) return;
    SLAHD.manual=true; SLAHD.tanggal=lt.tanggal; SLAHD.shift=lt.shift; slahdLoad(); };
  if(c) c.onclick=function(){
    var d=SLAHD.data; if(!d) return;
    var lines=['LAPORAN SLA PENGISIAN HD','HD/H5/SRT yang Belum di Refueling',
      fdate(d.tanggal)+' · Shift '+d.shift,
      'Total belum terisi '+d.belum+' dari '+d.total+' unit ('+d.persenTidakIsi+'%)',''];
    slahdArr(d.clusters).forEach(function(x){
      lines.push(x.nama.toUpperCase()+' ('+x.belum+' unit)');
      var bu=slahdArr(x.belumUnits); lines.push(bu.length?bu.join(', '):'Semua sudah terisi');
      lines.push('');
    });
    if(slahdArr(d.bd).length){ lines.push('BD (tidak dihitung SLA): '+slahdArr(d.bd).map(function(k){return k.unit;}).join(', ')); lines.push(''); }
    lines.push('Catatan: unit di atas belum terinput refueling pada Shift '+d.shift+'.');
    lines.push('Mohon menjadi acuan pengisian shift berikutnya. Terima kasih.');
    var txt=lines.join('\n');
    if(navigator.clipboard&&navigator.clipboard.writeText)
      navigator.clipboard.writeText(txt).then(function(){ toast('Laporan grup tersalin'); }).catch(function(){ fail(new Error('Gagal menyalin laporan')); });
    else fail(new Error('Browser tidak mendukung salin otomatis'));
  };
}
