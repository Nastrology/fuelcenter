/* SLA Pengisian HD: ketercapaian pengisian HD/H5/SRT per shift per cluster,
   di bawah SLA Unit. Lokasi di-upload di card Upload (LOKASI HD), unit
   terisi otomatis dari input teman/APK + SS6. Laporan belum terisi per
   cluster tampil di dashboard, siap disalin buat grup. */
var SLAHD={tanggal:'',shift:1,data:null,manual:false};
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
  el.innerHTML=pageH('SLA Pengisian HD','Ketercapaian pengisian unit per shift · HD / H5 / SRT','')+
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
function slahdRender(){
  var d=SLAHD.data, b=$('#slahdBody'); if(!d||!b) return;
  var tools='<div class="tools" style="display:flex;gap:8px;flex-wrap:wrap;align-items:end;margin-bottom:12px">'+
    '<label>Tanggal <input type="date" id="slahdTgl" value="'+d.tanggal+'"></label>'+
    '<label>Shift <select id="slahdShift"><option value="1"'+(d.shift===1?' selected':'')+'>Shift 1</option>'+
    '<option value="2"'+(d.shift===2?' selected':'')+'>Shift 2</option></select></label>'+
    '<span class="sp"></span><button type="button" class="btn" id="slahdSalin">Salin Laporan Grup</button></div>';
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
  var clusterBars=slahdArr(d.clusters).map(function(c){
    var warna=c.persen>=45?'#16a34a':c.persen>=33?'#f97316':'#dc2626';
    return '<div style="margin-bottom:12px"><div style="display:flex;justify-content:space-between;gap:8px"><b>'+esc(c.nama)+'</b>'+
      '<span class="mu">'+c.sudah+'/'+c.total+' · <b>'+c.persen+'%</b></span></div>'+
      '<div style="height:10px;border-radius:99px;background:rgba(100,116,139,.25);overflow:hidden;margin-top:4px">'+
      '<div style="height:100%;width:'+c.persen+'%;background:'+warna+';border-radius:99px"></div></div></div>';
  }).join('');
  var kritisRows=slahdArr(d.kritis).map(function(k){
    var cls=k.status==='KRITIS'?'bad':k.status==='WASPADA'||k.status==='CEK DATA'?'warn':'ok';
    return '<tr><td><b>'+esc(k.unit)+'</b></td><td>'+esc(k.cluster)+'</td>'+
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
      return '<tr><td><b>'+esc(k.unit)+'</b><br>'+statusChip(k.status)+'</td>'+
        '<td>'+(k.terakhirIsi?fdate(k.terakhirIsi.tanggal)+'<br>Shift '+esc(k.terakhirIsi.shift):'Belum ada data')+'</td>'+
        '<td>'+(k.terakhirIsi?n0(k.terakhirIsi.liter)+' L':'-')+'</td>'+
        '<td>'+sisaCell(k)+'</td>'+
        '<td>'+(k.ketahananJam==null?'-':'±'+n0(k.ketahananJam)+' jam')+
        (k.habis?'<br><span class="mu">habis '+fdate(k.habis.tanggal)+' S'+k.habis.shift+'</span>':'')+'</td></tr>';
    }).join(''):'<tr><td class="empty" colspan="5">Semua sudah terisi</td></tr>'; };
  var laporan=(Array.isArray(d.lokasiDetail)?d.lokasiDetail:slahdArr(d.clusters)).map(function(c){
    return '<div class="card" style="padding:0;overflow:hidden">'+
      '<div style="background:#17365d;color:#fff;padding:10px 14px;display:flex;justify-content:space-between;align-items:center">'+
      '<b style="letter-spacing:.04em">'+esc(String(c.nama).toUpperCase())+'</b><span class="bq" style="background:#f2c200;color:#111">'+c.belum+' belum</span></div>'+
      '<div class="tbl-wrap"><table class="dense"><thead><tr><th>Unit</th><th>Terakhir Isi</th><th>Liter</th><th>Estimasi Sisa</th><th>Ketahanan</th></tr></thead><tbody>'+
      detailRows(c.belumDetail)+'</tbody></table></div></div>';
  }).join('');
  /* Card lokasi kode unit saja (mockup Joseph 2026-12-29): tambahan di
     bawah card lama, enam lokasi rapih, isi cuma kode unit belum terisi
     + titik warna status. Breakdown terpisah: nama unit + lokasi. */
  var namaLokasi=function(n){ return String(n||'').toLowerCase().replace(/(^|\s)([a-z]+)/g,function(_,sp,w){
    return sp+(/^(hd|fmc)$/.test(w)?w.toUpperCase():w.charAt(0).toUpperCase()+w.slice(1)); }); };
  var titikWarna={KRITIS:'#dc2626',WASPADA:'#ea580c','CEK DATA':'#ca8a04',AMAN:'#16a34a'};
  var cardLokasi='<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px;margin-bottom:14px">'+
    (Array.isArray(d.lokasiDetail)?d.lokasiDetail:slahdArr(d.clusters)).map(function(c){
      var chips=slahdArr(c.belumDetail).map(function(k){
        return '<span title="'+esc(k.status||'')+'" style="display:inline-flex;align-items:center;gap:7px;border:1px solid rgba(100,116,139,.45);'+
          'border-radius:9px;padding:7px 11px;font-weight:700"><span style="width:10px;height:10px;border-radius:50%;background:'+
          (titikWarna[k.status]||'#94a3b8')+'"></span>'+esc(k.unit)+'</span>';
      }).join('');
      if(!chips&&slahdArr(c.belumUnits).length) chips=slahdArr(c.belumUnits).map(function(u){
        return '<span style="display:inline-flex;align-items:center;gap:7px;border:1px solid rgba(100,116,139,.45);'+
          'border-radius:9px;padding:7px 11px;font-weight:700"><span style="width:10px;height:10px;border-radius:50%;background:#94a3b8"></span>'+esc(u)+'</span>';
      }).join('');
      return '<div class="card" style="padding:0;overflow:hidden">'+
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:12px 16px;background:rgba(100,116,139,.08)">'+
        '<b style="font-size:16px">'+esc(namaLokasi(c.nama))+'</b>'+
        '<span class="bq" style="background:'+(c.belum?'#fef2f2':'#f0fdf4')+';color:'+(c.belum?'#b91c1c':'#15803d')+
        ';border:1px solid '+(c.belum?'#fecaca':'#bbf7d0')+'">'+n0(c.belum)+' unit</span></div>'+
        '<div style="display:flex;flex-wrap:wrap;gap:8px;padding:14px 16px;align-content:flex-start">'+
        (chips||'<span class="mu">Semua sudah terisi</span>')+'</div></div>';
    }).join('')+'</div>';
  var bdList=slahdArr(d.bd);
  var breakdownCard=bdList.length?
    '<div class="card" style="background:#fffbeb;border:1px solid #fde68a;margin-bottom:14px">'+
    '<h3 style="margin:0 0 12px;color:#92400e">Breakdown — nama unit + lokasi</h3>'+
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px">'+
    bdList.map(function(k){ return '<div style="background:#fff;border:1px solid #fde68a;border-radius:10px;padding:10px 14px">'+
      '<b style="color:#b91c1c;font-size:16px">'+esc(k.unit)+'</b><br><span class="mu">'+esc(namaLokasi(k.lokasi||'-'))+'</span></div>'; }).join('')+
    '</div></div>':'';
  var bdHtml=bdList.length?
    '<div style="margin:18px 0 10px"><h3 style="margin:0">BD — Tidak Dihitung SLA ('+n0(d.bdTotal)+' unit)</h3></div>'+
    '<div class="card tc"><div class="tbl-wrap"><table class="dense"><thead><tr><th>Unit</th><th>Lokasi Unit</th><th>Terakhir Isi</th><th>Liter Terakhir</th><th>Estimasi Sisa</th></tr></thead><tbody>'+
    bdList.map(function(k){ return '<tr><td><b>'+esc(k.unit)+'</b></td><td>'+esc(k.lokasi||'-')+'</td>'+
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
    (kritisRows||'<tr><td class="empty" colspan="9">Semua unit sudah terisi shift ini</td></tr>')+'</tbody></table></div></div>'+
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
